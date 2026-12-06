-- Onside Hub v2 — Zinc background checks (DBS, right to work and other checks)
--
-- * Each club connects its own Zinc account. The API key and webhook signing
--   token are stored encrypted in Supabase Vault, never in an ordinary table,
--   and only the server (service role) can read them back.
-- * HR managers and owners send and follow requests. Recruiters can't see them.
-- * Status updates from Zinc are written only by the server, through
--   apply_zinc_update(), after the webhook signature has been checked and the
--   result re-fetched from Zinc. Users cannot edit Zinc's answers.
-- * Zinc results never verify a check by themselves: HR reviews the result and
--   records the check, as for any other evidence.

-- ---------------------------------------------------------------------------
-- Connection per club
-- ---------------------------------------------------------------------------
create table public.zinc_connections (
  org_id             uuid primary key references public.organisations (id) on delete cascade,
  api_key_secret_id  uuid not null,
  signing_secret_id  uuid not null,
  package_id         text check (package_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  package_name       text check (char_length(package_name) <= 200),
  connected_by       uuid references auth.users (id),
  connected_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.zinc_connections enable row level security;
create policy zinc_connection_read on public.zinc_connections for select to authenticated
  using (app.is_hr(org_id));
-- No insert/update/delete policies: changes go through the owner-only functions below.

create trigger zinc_connections_audit after insert or update or delete on public.zinc_connections
  for each row execute function audit.record();

-- ---------------------------------------------------------------------------
-- Requests sent to Zinc
-- ---------------------------------------------------------------------------
create table public.screening_requests (
  id                      uuid primary key default gen_random_uuid(),
  org_id                  uuid not null,
  person_id               uuid not null,
  provider_request_id     text unique check (provider_request_id ~ '^[A-Za-z0-9]{32}$'),
  package_id              text not null check (char_length(package_id) between 1 and 100),
  package_name            text not null check (char_length(package_name) between 1 and 200),
  -- Zinc's own values, kept as received (see src/lib/zinc.ts for meanings)
  status                  text check (char_length(status) <= 40),
  status_v2               text check (char_length(status_v2) <= 40),
  result                  text check (result in ('clear', 'consider')),
  checks                  jsonb not null default '[]' check (jsonb_typeof(checks) = 'array'),
  report_url              text check (report_url like 'https://app.zincwork.com/%'),
  dbs_certificate_number  text check (dbs_certificate_number ~ '^[0-9]{12}$'),
  dbs_issued_on           date,
  dbs_level               text check (dbs_level in ('basic', 'standard', 'enhanced')),
  requested_by            uuid references auth.users (id),
  requested_at            timestamptz not null default now(),
  last_synced_at          timestamptz,
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create index screening_requests_person_idx on public.screening_requests (person_id, requested_at desc);

-- One open request per person at a time. A finished or cancelled request
-- doesn't block a new one (e.g. a DBS renewal).
create unique index screening_requests_one_open on public.screening_requests (person_id)
  where coalesce(status, 'pending') not in ('completed', 'reviewed', 'cancelled');

alter table public.screening_requests enable row level security;
create policy screening_read on public.screening_requests for select to authenticated
  using (app.is_hr(org_id));
create policy screening_insert on public.screening_requests for insert to authenticated
  with check (app.is_hr(org_id));
-- A request that Zinc never accepted can be withdrawn; anything Zinc knows about stays.
create policy screening_delete on public.screening_requests for delete to authenticated
  using (app.is_hr(org_id) and provider_request_id is null);
-- No update for users at all: only apply_zinc_update() changes a request.
revoke update on public.screening_requests from authenticated, anon;
revoke insert, update, delete on public.zinc_connections from authenticated, anon;

create or replace function app.guard_screening_insert()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if row(new.provider_request_id, new.status, new.status_v2, new.result, new.report_url,
           new.dbs_certificate_number, new.dbs_issued_on, new.dbs_level, new.last_synced_at)
       is distinct from row(null::text, null::text, null::text, null::text, null::text,
                            null::text, null::date, null::text, null::timestamptz)
       or new.checks <> '[]'::jsonb then
      raise exception 'Zinc results can only be recorded by Zinc';
    end if;
  end if;
  new.requested_by := auth.uid();
  new.requested_at := now();
  return new;
end;
$$;
create trigger screening_guard before insert on public.screening_requests
  for each row execute function app.guard_screening_insert();

create trigger screening_audit after insert or update or delete on public.screening_requests
  for each row execute function audit.record();

-- ---------------------------------------------------------------------------
-- Owner functions: connect, choose package, disconnect
-- ---------------------------------------------------------------------------
create or replace function public.connect_zinc(p_org uuid, p_api_key text, p_signing_secret text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_row public.zinc_connections;
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can connect Zinc' using errcode = '42501';
  end if;
  if char_length(coalesce(p_api_key, '')) not between 16 and 500 or p_api_key ~ '\s'
     or char_length(coalesce(p_signing_secret, '')) not between 16 and 500 or p_signing_secret ~ '\s' then
    raise exception 'The API key or signing token doesn''t look right';
  end if;

  select * into v_row from public.zinc_connections where org_id = p_org for update;
  if found then
    perform vault.update_secret(v_row.api_key_secret_id, p_api_key);
    perform vault.update_secret(v_row.signing_secret_id, p_signing_secret);
    update public.zinc_connections
       set connected_by = auth.uid(), updated_at = now(), package_id = null, package_name = null
     where org_id = p_org;
  else
    insert into public.zinc_connections (org_id, api_key_secret_id, signing_secret_id, connected_by)
    values (
      p_org,
      vault.create_secret(p_api_key, 'zinc_api_key_' || p_org, 'Zinc API key'),
      vault.create_secret(p_signing_secret, 'zinc_signing_' || p_org, 'Zinc webhook signing token'),
      auth.uid());
  end if;
end;
$$;

create or replace function public.set_zinc_package(p_org uuid, p_package_id text, p_package_name text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can choose the Zinc package' using errcode = '42501';
  end if;
  update public.zinc_connections
     set package_id = p_package_id, package_name = left(p_package_name, 200), updated_at = now()
   where org_id = p_org;
  if not found then raise exception 'Connect Zinc first'; end if;
end;
$$;

create or replace function public.disconnect_zinc(p_org uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_row public.zinc_connections;
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can disconnect Zinc' using errcode = '42501';
  end if;
  delete from public.zinc_connections where org_id = p_org returning * into v_row;
  if found then
    delete from vault.secrets where id in (v_row.api_key_secret_id, v_row.signing_secret_id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Server-only functions (service role). Never granted to signed-in users.
-- ---------------------------------------------------------------------------

-- Decrypted credentials for a club. Used by src/lib/zinc.ts on the server.
create or replace function public.zinc_credentials(p_org uuid)
returns table (api_key text, signing_secret text, package_id text, package_name text)
language sql stable security definer set search_path = ''
as $$
  select k.decrypted_secret, s.decrypted_secret, c.package_id, c.package_name
  from public.zinc_connections c
  join vault.decrypted_secrets k on k.id = c.api_key_secret_id
  join vault.decrypted_secrets s on s.id = c.signing_secret_id
  where c.org_id = p_org;
$$;

-- Which club and Zinc request a webhook URL refers to.
create or replace function public.screening_target(p_screening uuid)
returns table (org_id uuid, person_id uuid, provider_request_id text)
language sql stable security definer set search_path = ''
as $$
  select r.org_id, r.person_id, r.provider_request_id from public.screening_requests r where r.id = p_screening;
$$;

create or replace function public.apply_zinc_update(
  p_screening              uuid,
  p_provider_request_id    text,
  p_status                 text,
  p_status_v2              text,
  p_result                 text,
  p_checks                 jsonb,
  p_report_url             text,
  p_dbs_certificate_number text,
  p_dbs_issued_on          date,
  p_dbs_level              text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.screening_requests
     set provider_request_id    = coalesce(provider_request_id, p_provider_request_id),
         status                 = coalesce(p_status, status),
         status_v2              = coalesce(p_status_v2, status_v2),
         result                 = coalesce(p_result, result),
         checks                 = coalesce(p_checks, checks),
         report_url             = coalesce(p_report_url, report_url),
         dbs_certificate_number = coalesce(p_dbs_certificate_number, dbs_certificate_number),
         dbs_issued_on          = coalesce(p_dbs_issued_on, dbs_issued_on),
         dbs_level              = coalesce(p_dbs_level, dbs_level),
         last_synced_at         = now()
   where id = p_screening
     -- once linked to a Zinc request, it can't be re-pointed at another
     and (provider_request_id is null or provider_request_id = p_provider_request_id);
  if not found then raise exception 'Screening request not found or does not match'; end if;
end;
$$;

revoke all on function
  public.connect_zinc(uuid, text, text), public.set_zinc_package(uuid, text, text), public.disconnect_zinc(uuid),
  public.zinc_credentials(uuid), public.screening_target(uuid),
  public.apply_zinc_update(uuid, text, text, text, text, jsonb, text, text, date, text)
  from public, anon, authenticated;
grant execute on function
  public.connect_zinc(uuid, text, text), public.set_zinc_package(uuid, text, text), public.disconnect_zinc(uuid)
  to authenticated;
grant execute on function
  public.zinc_credentials(uuid), public.screening_target(uuid),
  public.apply_zinc_update(uuid, text, text, text, text, jsonb, text, text, date, text)
  to service_role;
