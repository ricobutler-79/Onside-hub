-- Onside Hub v2 — foundation
-- Clubs (organisations), memberships and roles, two-step sign-in enforcement,
-- and an append-only audit trail.
--
-- Security model
--  * Every business table carries org_id and has row level security (RLS) on.
--  * Permission helpers live in the private "app" schema, which the public API
--    does not expose.
--  * Admin roles (owner, hr_manager, recruiter) only count when the session has
--    passed two-step sign-in (Supabase "aal2"). A stolen password alone opens nothing.
--  * Audit rows are written by triggers and can never be edited or deleted.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, anon;

create type public.org_role as enum ('owner', 'hr_manager', 'recruiter', 'staff');

-- ---------------------------------------------------------------------------
-- Organisations (one per club / business)
-- ---------------------------------------------------------------------------
create table public.organisations (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (char_length(name) between 1 and 120),
  slug                  text not null unique
                        check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$')
                        -- these names are taken by the app's own pages
                        check (slug not in ('sign-in', 'forgot-password', 'auth', 'account', 'mfa', 'reference', 'api', 'apply')),
  required_references   smallint not null default 2 check (required_references between 1 and 5),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table public.memberships (
  org_id      uuid not null references public.organisations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.org_role not null,
  can_finance boolean not null default false,     -- franchises, profit share, payroll (owners always can)
  can_operations boolean not null default false,  -- Pulse and the rota (owners always can)
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- ---------------------------------------------------------------------------
-- Permission helpers
-- ---------------------------------------------------------------------------

-- True when the current session completed two-step sign-in.
create or replace function app.mfa_verified()
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

-- True when the current user holds one of the given roles in the org.
-- Admin roles require a two-step verified session; 'staff' does not.
create or replace function app.has_role(p_org uuid, p_roles public.org_role[])
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.org_id = p_org
      and m.user_id = auth.uid()
      and m.role = any (p_roles)
      and (m.role = 'staff' or app.mfa_verified())
  );
$$;

create or replace function app.is_hr(p_org uuid)
returns boolean language sql stable set search_path = ''
as $$ select app.has_role(p_org, array['owner','hr_manager']::public.org_role[]); $$;

create or replace function app.is_recruiter(p_org uuid)
returns boolean language sql stable set search_path = ''
as $$ select app.has_role(p_org, array['owner','hr_manager','recruiter']::public.org_role[]); $$;

create or replace function app.is_owner(p_org uuid)
returns boolean language sql stable set search_path = ''
as $$ select app.has_role(p_org, array['owner']::public.org_role[]); $$;

revoke all on all functions in schema app from public;
grant execute on function app.mfa_verified(), app.has_role(uuid, public.org_role[]),
  app.is_hr(uuid), app.is_recruiter(uuid), app.is_owner(uuid) to authenticated;

-- Keep updated_at honest.
create or replace function app.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end; $$;

create trigger organisations_touch before update on public.organisations
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Audit trail (append-only). Records who changed what, and which fields —
-- not the values, so sensitive details are not copied into a second place.
-- ---------------------------------------------------------------------------
create schema if not exists audit;
revoke all on schema audit from public;

create table audit.events (
  id              bigint generated always as identity primary key,
  org_id          uuid not null,
  table_name      text not null,
  row_id          uuid,
  action          text not null check (action in ('insert','update','delete')),
  changed_fields  text[] not null default '{}',
  actor           uuid,
  at              timestamptz not null default now()
);
create index audit_events_org_idx on audit.events (org_id, at desc);
create index audit_events_row_idx on audit.events (row_id);

create or replace function audit.record()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_fields text[] := '{}';
begin
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_fields
    from jsonb_object_keys(v_new) k
    where k <> 'updated_at' and v_new -> k is distinct from v_old -> k;
    if cardinality(v_fields) = 0 then
      return new;
    end if;
  end if;

  insert into audit.events (org_id, table_name, row_id, action, changed_fields, actor)
  values (
    coalesce(v_new ->> 'org_id', v_old ->> 'org_id')::uuid,
    tg_table_name,
    nullif(coalesce(v_new ->> 'id', v_old ->> 'id'), '')::uuid,
    lower(tg_op),
    v_fields,
    auth.uid()
  );
  return coalesce(new, old);
end;
$$;

-- Nobody edits history: not users, not admins.
create or replace function audit.block_change()
returns trigger language plpgsql set search_path = ''
as $$ begin raise exception 'Audit history cannot be changed'; end; $$;
create trigger audit_events_immutable before update or delete on audit.events
  for each row execute function audit.block_change();

-- Owners and HR managers can read their own club's history through this view.
create view public.audit_log with (security_invoker = false) as
  select e.id, e.org_id, e.table_name, e.row_id, e.action, e.changed_fields, e.actor, e.at
  from audit.events e
  where app.is_hr(e.org_id);
revoke all on public.audit_log from public, anon;
grant select on public.audit_log to authenticated;

create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function audit.record();

-- ---------------------------------------------------------------------------
-- RLS: organisations and memberships
-- ---------------------------------------------------------------------------
alter table public.organisations enable row level security;
alter table public.memberships enable row level security;

create policy org_read on public.organisations for select to authenticated
  using (exists (select 1 from public.memberships m where m.org_id = id and m.user_id = auth.uid()));
create policy org_update on public.organisations for update to authenticated
  using (app.is_owner(id)) with check (app.is_owner(id));

-- People see their own memberships; owners see and manage the whole team.
create policy membership_read on public.memberships for select to authenticated
  using (user_id = auth.uid() or app.is_owner(org_id));
create policy membership_insert on public.memberships for insert to authenticated
  with check (app.is_owner(org_id));
create policy membership_update on public.memberships for update to authenticated
  using (app.is_owner(org_id)) with check (app.is_owner(org_id));
create policy membership_delete on public.memberships for delete to authenticated
  using (app.is_owner(org_id));

-- A club must always keep at least one owner.
create or replace function app.keep_an_owner()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (
       select 1 from public.memberships m
       where m.org_id = old.org_id and m.role = 'owner' and m.user_id <> old.user_id)
     -- allow the cascade when the whole club is being deleted
     and exists (select 1 from public.organisations o where o.id = old.org_id)
  then
    raise exception 'A club must keep at least one owner';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger memberships_keep_owner before update or delete on public.memberships
  for each row execute function app.keep_an_owner();

-- Stamp who added a member.
create or replace function app.stamp_membership()
returns trigger language plpgsql set search_path = ''
as $$ begin new.created_by := auth.uid(); new.created_at := now(); return new; end; $$;
create trigger memberships_stamp before insert on public.memberships
  for each row execute function app.stamp_membership();

-- Creating a club: the creator becomes its owner. Requires two-step sign-in so
-- every owner has it from day one.
create or replace function public.create_organisation(p_name text, p_slug text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not app.mfa_verified() then raise exception 'Set up two-step sign-in first'; end if;
  insert into public.organisations (name, slug) values (trim(p_name), lower(trim(p_slug)))
    returning id into v_id;
  -- Insert directly (bypassing the owner-only policy) because no owner exists yet.
  insert into public.memberships (org_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end;
$$;
revoke all on function public.create_organisation(text, text) from public, anon;
grant execute on function public.create_organisation(text, text) to authenticated;

-- Tighten Supabase's default grants: anonymous visitors get nothing unless a
-- later migration grants a specific function.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public, anon;
