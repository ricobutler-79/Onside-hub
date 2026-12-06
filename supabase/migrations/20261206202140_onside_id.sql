-- OnsideID: a live staff ID in the Onside portal, and a check page for schools.
--
--   people.photo_path      staff photo in the private staff-photos bucket (HR sets it)
--   app.is_cleared()       active, with ID, right to work and DBS verified: the same
--                          checks app.start_check() needs to start work (the barred
--                          list counts once DBS is verified)
--   my_onside_id()         the signed-in member of staff's own ID card details
--   id_check_schools       schools that may check a visitor; passcodes stored as bcrypt hashes
--   id_checks              log of every school search, kept for HR
--   check_staff_id()       the school check: club + school passcode + DBS certificate number.
--                          Shows only name, role, photo, cleared or not, and the DBS month.
--                          Throttled per device and per club; every attempt is logged.

-- ---------------------------------------------------------------------------
-- Staff photo
-- ---------------------------------------------------------------------------
alter table public.people add column photo_path text
  check (photo_path is null or photo_path like org_id::text || '/' || id::text || '/%');

create or replace function app.guard_person_photo()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.photo_path is distinct from (case when tg_op = 'UPDATE' then old.photo_path end)
     and not app.is_hr(new.org_id) then
    raise exception 'Only an HR manager or owner can change a staff photo';
  end if;
  return new;
end;
$$;
create trigger people_guard_photo before insert or update on public.people
  for each row execute function app.guard_person_photo();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-photos', 'staff-photos', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy staff_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-photos' and app.is_hr(app.try_uuid((storage.foldername(name))[1])));
create policy staff_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'staff-photos'
         and (app.is_recruiter(app.try_uuid((storage.foldername(name))[1]))
              or app.is_self(app.try_uuid((storage.foldername(name))[2]))));
create policy staff_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'staff-photos' and app.is_hr(app.try_uuid((storage.foldername(name))[1])));

-- ---------------------------------------------------------------------------
-- Cleared to work, and the member of staff's own ID
-- ---------------------------------------------------------------------------
create or replace function app.is_cleared(p_person uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select p.status = 'active'
       and (select count(*) from public.checks c
            where c.person_id = p.id and c.status = 'verified'
              and c.type in ('identity', 'right_to_work', 'dbs')) = 3
    from public.people p where p.id = p_person), false);
$$;

create or replace function public.my_onside_id()
returns table (person_id uuid, club text, first_name text, last_name text, job_title text,
               setting text, status public.person_status, cleared boolean, dbs_checked_on date, photo_path text)
language sql stable security definer set search_path = ''
as $$
  select p.id, o.name, p.first_name, p.last_name, p.job_title, p.setting, p.status,
         app.is_cleared(p.id),
         (select c.checked_on from public.checks c where c.person_id = p.id and c.type = 'dbs' and c.status = 'verified'),
         p.photo_path
  from public.people p
  join public.organisations o on o.id = p.org_id
  where p.user_id = auth.uid() and p.status <> 'applicant'
  order by o.name;
$$;
revoke all on function public.my_onside_id() from public, anon;
grant execute on function public.my_onside_id() to authenticated;

-- ---------------------------------------------------------------------------
-- Schools and their passcodes
-- ---------------------------------------------------------------------------
create table public.id_check_schools (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organisations (id) on delete cascade,
  name           text not null check (char_length(name) between 2 and 120),
  passcode_hash  text not null,
  enabled        boolean not null default true,
  created_by     uuid references auth.users (id),
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz,
  unique (org_id, id)
);
create unique index id_check_schools_name_idx on public.id_check_schools (org_id, lower(name));

create table public.id_checks (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organisations (id) on delete cascade,
  school_id   uuid references public.id_check_schools (id) on delete set null,
  person_id   uuid references public.people (id) on delete set null,
  outcome     text not null check (outcome in ('match', 'no_match', 'bad_passcode', 'too_many')),
  client_key  text not null check (client_key ~ '^[0-9a-f]{64}$'),
  checked_at  timestamptz not null default now()
);
create index id_checks_org_idx on public.id_checks (org_id, checked_at desc);
create index id_checks_client_idx on public.id_checks (client_key, checked_at desc);

alter table public.id_check_schools enable row level security;
alter table public.id_checks enable row level security;
create policy id_check_schools_hr_read on public.id_check_schools for select to authenticated
  using (app.is_hr(org_id));
create policy id_checks_hr_read on public.id_checks for select to authenticated
  using (app.is_hr(org_id));
-- Only the functions below write these tables.
revoke insert, update, delete on public.id_check_schools, public.id_checks from authenticated, anon;

create trigger id_check_schools_audit after insert or update or delete on public.id_check_schools
  for each row execute function audit.record();

-- Ten characters without look-alikes (no 0/O, 1/I/L), shown as ABCDE-FGHJK.
create or replace function app.new_passcode()
returns text language plpgsql volatile set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(10);
  v_code text := '';
begin
  for i in 0..9 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  end loop;
  return v_code;
end;
$$;

create or replace function public.add_id_check_school(p_org uuid, p_name text)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_code text := app.new_passcode();
begin
  if not app.is_hr(p_org) then raise exception 'Only an HR manager or owner can add schools' using errcode = '42501'; end if;
  insert into public.id_check_schools (org_id, name, passcode_hash, created_by)
  values (p_org, trim(p_name), extensions.crypt(v_code, extensions.gen_salt('bf', 10)), auth.uid());
  return substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5);
exception when unique_violation then
  raise exception 'That school is already on the list';
end;
$$;

create or replace function public.reset_id_check_passcode(p_school uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_org uuid; v_code text := app.new_passcode();
begin
  select org_id into v_org from public.id_check_schools where id = p_school;
  if v_org is null or not app.is_hr(v_org) then raise exception 'School not found' using errcode = '42501'; end if;
  update public.id_check_schools
     set passcode_hash = extensions.crypt(v_code, extensions.gen_salt('bf', 10)), enabled = true
   where id = p_school;
  return substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5);
end;
$$;

create or replace function public.set_id_check_school_enabled(p_school uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_org uuid;
begin
  select org_id into v_org from public.id_check_schools where id = p_school;
  if v_org is null or not app.is_hr(v_org) then raise exception 'School not found' using errcode = '42501'; end if;
  update public.id_check_schools set enabled = coalesce(p_enabled, false) where id = p_school;
end;
$$;

-- ---------------------------------------------------------------------------
-- The school check
-- ---------------------------------------------------------------------------
-- p_client is a SHA-256 the server makes from the requester's network address,
-- so the log never holds an address and wrong guesses can be throttled.
create or replace function public.check_staff_id(p_club text, p_passcode text, p_dbs text, p_client text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_org public.organisations;
  v_school public.id_check_schools;
  v_code text := upper(regexp_replace(coalesce(p_passcode, ''), '[^A-Za-z0-9]', '', 'g'));
  v_dbs text := regexp_replace(coalesce(p_dbs, ''), '\D', '', 'g');
  v_person public.people;
  v_dbs_on date;
begin
  if p_client !~ '^[0-9a-f]{64}$' then raise exception 'Invalid request'; end if;
  select * into v_org from public.organisations where slug = lower(coalesce(p_club, ''));
  if not found then return jsonb_build_object('result', 'bad_passcode'); end if;

  -- Throttle: 10 failed tries per device in 15 minutes, 50 wrong passcodes per club in 15 minutes.
  if (select count(*) from public.id_checks
      where client_key = p_client and checked_at > now() - interval '15 minutes'
        and outcome in ('bad_passcode', 'no_match', 'too_many')) >= 10
     or (select count(*) from public.id_checks
         where org_id = v_org.id and checked_at > now() - interval '15 minutes'
           and outcome = 'bad_passcode') >= 50 then
    insert into public.id_checks (org_id, outcome, client_key) values (v_org.id, 'too_many', p_client);
    return jsonb_build_object('result', 'too_many');
  end if;

  if char_length(v_code) = 10 then
    select * into v_school from public.id_check_schools s
     where s.org_id = v_org.id and s.enabled and s.passcode_hash = extensions.crypt(v_code, s.passcode_hash)
     limit 1;
  end if;
  if v_school.id is null then
    insert into public.id_checks (org_id, outcome, client_key) values (v_org.id, 'bad_passcode', p_client);
    return jsonb_build_object('result', 'bad_passcode');
  end if;

  -- One school: no more than 60 searches an hour.
  if (select count(*) from public.id_checks
      where school_id = v_school.id and checked_at > now() - interval '1 hour') >= 60 then
    insert into public.id_checks (org_id, school_id, outcome, client_key) values (v_org.id, v_school.id, 'too_many', p_client);
    return jsonb_build_object('result', 'too_many');
  end if;
  update public.id_check_schools set last_used_at = now() where id = v_school.id;

  if char_length(v_dbs) = 12 then
    select p.* into v_person
      from public.people p
      join public.checks c on c.person_id = p.id and c.type = 'dbs'
     where p.org_id = v_org.id and p.status <> 'applicant'
       and regexp_replace(coalesce(c.reference, ''), '\D', '', 'g') = v_dbs
     limit 1;
  end if;
  if v_person.id is null then
    insert into public.id_checks (org_id, school_id, outcome, client_key) values (v_org.id, v_school.id, 'no_match', p_client);
    return jsonb_build_object('result', 'no_match', 'school', v_school.name);
  end if;

  select c.checked_on into v_dbs_on from public.checks c
   where c.person_id = v_person.id and c.type = 'dbs' and c.status = 'verified';
  insert into public.id_checks (org_id, school_id, person_id, outcome, client_key)
  values (v_org.id, v_school.id, v_person.id, 'match', p_client);

  return jsonb_build_object(
    'result', 'match',
    'school', v_school.name,
    'club', v_org.name,
    'first_name', v_person.first_name,
    'last_name', v_person.last_name,
    'job_title', v_person.job_title,
    'setting', v_person.setting,
    'current', v_person.status = 'active',
    'cleared', app.is_cleared(v_person.id),
    'dbs_month', to_char(v_dbs_on, 'YYYY-MM'),
    'photo_path', v_person.photo_path,
    'checked_at', now());
end;
$$;

revoke all on function public.add_id_check_school(uuid, text), public.reset_id_check_passcode(uuid),
  public.set_id_check_school_enabled(uuid, boolean), public.check_staff_id(text, text, text, text) from public, anon;
grant execute on function public.add_id_check_school(uuid, text), public.reset_id_check_passcode(uuid),
  public.set_id_check_school_enabled(uuid, boolean) to authenticated;
grant execute on function public.check_staff_id(text, text, text, text) to anon, authenticated;
revoke all on function app.new_passcode() from public, anon, authenticated;

-- Reserve the school check address so no club can take it.
alter table public.organisations drop constraint if exists organisations_slug_check1;
alter table public.organisations add constraint organisations_slug_reserved
  check (slug not in ('sign-in', 'forgot-password', 'auth', 'account', 'mfa', 'reference', 'api', 'apply', 'check'));
