-- Staff check their own details. Before launch every member of staff is emailed an invitation to
-- sign in to the Onside portal, check the personal details the club holds about them, correct
-- anything that is wrong and confirm them.
--
--   detail_checks            one row per person: when they were invited (and how many times) and
--                            when they last confirmed. Written only by the functions below.
--   my_details()             the signed-in member of staff's own details, to check.
--   confirm_my_details()     saves their corrections and records that they confirmed.
--   record_details_invites() HR: records that an invitation was emailed.
--
-- Staff can change their phone number, date of birth, home address and emergency contact. They
-- can't change their name or email here (the name must match signed documents and the email is
-- their sign-in), nor anything else on their record. person_details stays HR only: staff read and
-- write their own row only through these two functions.

create table public.detail_checks (
  person_id     uuid primary key,
  org_id        uuid not null,
  invited_at    timestamptz,
  invites       int not null default 0 check (invites >= 0),
  confirmed_at  timestamptz,
  updated_at    timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create index detail_checks_org_idx on public.detail_checks (org_id);

create trigger detail_checks_touch before update on public.detail_checks
  for each row execute function app.touch_updated_at();
create trigger detail_checks_audit after insert or update or delete on public.detail_checks
  for each row execute function audit.record();

alter table public.detail_checks enable row level security;
-- Read: the club's recruiters, HR and owner, and the person themselves. No write policy and no
-- write grant: only the functions below change it.
create policy detail_checks_read on public.detail_checks for select to authenticated
  using (app.is_recruiter(org_id) or app.is_self(person_id));
revoke all on public.detail_checks from anon, authenticated;
grant select on public.detail_checks to authenticated;

-- ---------------------------------------------------------------------------
-- The signed-in member of staff's own details
-- ---------------------------------------------------------------------------
create or replace function public.my_details()
returns table (person_id uuid, club text, first_name text, last_name text, email text, job_title text,
               phone text, date_of_birth date, home_address text, emergency_contact text, confirmed_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id, o.name, p.first_name, p.last_name, p.email, p.job_title,
         p.phone, d.date_of_birth, d.home_address, d.emergency_contact, c.confirmed_at
  from public.people p
  join public.organisations o on o.id = p.org_id
  left join public.person_details d on d.person_id = p.id
  left join public.detail_checks c on c.person_id = p.id
  where p.user_id = auth.uid() and p.status = 'active'
  order by o.name;
$$;
revoke all on function public.my_details() from public, anon;
grant execute on function public.my_details() to authenticated;

create or replace function public.confirm_my_details(
  p_person uuid, p_phone text, p_date_of_birth date, p_home_address text, p_emergency_contact text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_phone text := nullif(btrim(p_phone), '');
  v_address text := nullif(btrim(p_home_address), '');
  v_contact text := nullif(btrim(p_emergency_contact), '');
begin
  select p.org_id into v_org from public.people p
   where p.id = p_person and p.user_id = auth.uid() and p.status = 'active';
  if v_org is null then
    raise exception 'You can only confirm your own details' using errcode = '42501';
  end if;
  if v_phone is null or p_date_of_birth is null or v_address is null or v_contact is null then
    raise exception 'Please fill in your phone number, date of birth, address and emergency contact';
  end if;
  if char_length(v_phone) > 30 or char_length(v_address) > 300 or char_length(v_contact) > 200 then
    raise exception 'One of your answers is too long. Please shorten it and try again';
  end if;
  if p_date_of_birth < date '1900-01-01' or p_date_of_birth > current_date - interval '13 years' then
    raise exception 'Please check your date of birth';
  end if;

  update public.people set phone = v_phone where id = p_person and phone is distinct from v_phone;

  insert into public.person_details (person_id, org_id, date_of_birth, home_address, emergency_contact)
  values (p_person, v_org, p_date_of_birth, v_address, v_contact)
  on conflict (person_id) do update
    set date_of_birth = excluded.date_of_birth,
        home_address = excluded.home_address,
        emergency_contact = excluded.emergency_contact;

  insert into public.detail_checks (person_id, org_id, confirmed_at)
  values (p_person, v_org, now())
  on conflict (person_id) do update set confirmed_at = now();
end;
$$;
revoke all on function public.confirm_my_details(uuid, text, date, text, text) from public, anon;
grant execute on function public.confirm_my_details(uuid, text, date, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- HR: record that invitations were emailed
-- ---------------------------------------------------------------------------
create or replace function public.record_details_invites(p_org uuid, p_people uuid[])
returns int
language plpgsql security definer set search_path = ''
as $$
declare v_count int;
begin
  if not app.is_hr(p_org) then
    raise exception 'Only an HR manager or owner can invite staff to check their details' using errcode = '42501';
  end if;
  insert into public.detail_checks (person_id, org_id, invited_at, invites)
  select p.id, p.org_id, now(), 1
  from public.people p
  where p.org_id = p_org and p.id = any(p_people) and p.status = 'active'
  on conflict (person_id) do update
    set invited_at = now(), invites = public.detail_checks.invites + 1;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.record_details_invites(uuid, uuid[]) from public, anon;
grant execute on function public.record_details_invites(uuid, uuid[]) to authenticated;
