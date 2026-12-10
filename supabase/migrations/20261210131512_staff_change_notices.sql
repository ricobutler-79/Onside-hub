-- Rota: tell the school when the member of staff changes.
-- After a swap on the rota, the hub asks "Do you want to email the school?". Saying yes sends the
-- school's own contact the new person's name, DBS certificate number, DBS date and that the check is
-- verified. Rules, all enforced here:
--   * each site has one contact for these emails, and only HR or the owner can set or change it
--     (rota managers can't point DBS details at another address);
--   * nothing can be sent unless the person's DBS check is verified with a number and date on record;
--   * rota managers never read a DBS number: staff_change_notice() tells them only whether it is
--     ready, and the number itself comes from staff_change_notice_details(), server role only;
--   * every email sent is recorded in staff_change_notices (audited, never edited).

alter table public.sites
  add column staff_contact_name text check (staff_contact_name is null or char_length(staff_contact_name) <= 120),
  add column staff_contact_email text check (staff_contact_email is null
    or (char_length(staff_contact_email) <= 254 and staff_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));

create or replace function app.guard_site_contact()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is null then return new; end if;  -- migrations and the server role
  if (tg_op = 'INSERT' and (new.staff_contact_email is not null or new.staff_contact_name is not null))
     or (tg_op = 'UPDATE' and (new.staff_contact_email is distinct from old.staff_contact_email
                               or new.staff_contact_name is distinct from old.staff_contact_name)) then
    if not app.is_hr(new.org_id) then
      raise exception 'Only HR or the owner can set who is emailed about staff changes' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger sites_guard_contact before insert or update on public.sites
  for each row execute function app.guard_site_contact();

create table public.staff_change_notices (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  site_id     uuid not null,
  shift_id    uuid not null,
  person_id   uuid not null,
  shift_date  date not null,
  sent_to     text not null check (char_length(sent_to) <= 254),
  sent_by     uuid references auth.users (id) default auth.uid(),
  sent_at     timestamptz not null default now(),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade,
  foreign key (org_id, shift_id) references public.shifts (org_id, id) on delete cascade,
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create index staff_change_notices_idx on public.staff_change_notices (org_id, shift_id, sent_at desc);

alter table public.staff_change_notices enable row level security;
create policy staff_change_notices_read on public.staff_change_notices for select to authenticated
  using (org_id = any ((select app.operations_orgs())::uuid[]) or org_id = any ((select app.hr_orgs())::uuid[]));
create trigger staff_change_notices_audit after insert or update or delete on public.staff_change_notices
  for each row execute function audit.record();
revoke all on public.staff_change_notices from anon, authenticated;
grant select on public.staff_change_notices to authenticated;

-- What the rota needs to ask the question. No DBS number or date: only whether they are ready.
create or replace function public.staff_change_notice(p_shift uuid)
returns table (
  shift_id uuid, site_id uuid, site_name text, contact_name text, contact_email text,
  person_id uuid, person_name text, shift_date date, starts_at time, ends_at time, label text,
  dbs_ready boolean, last_sent_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
declare v_org uuid;
begin
  select s.org_id into v_org from public.shifts s where s.id = p_shift;
  if v_org is null or not app.is_operations(v_org) then
    raise exception 'Shift not found' using errcode = '42501';
  end if;
  return query
    select s.id, t.id, t.name, t.staff_contact_name, t.staff_contact_email,
           p.id, p.first_name || ' ' || p.last_name, s.shift_date, s.starts_at, s.ends_at, s.label,
           exists (select 1 from public.checks c
                    where c.org_id = s.org_id and c.person_id = s.person_id and c.type = 'dbs' and c.status = 'verified'
                      and nullif(trim(c.reference), '') is not null and c.checked_on is not null),
           (select max(n.sent_at) from public.staff_change_notices n
             where n.org_id = s.org_id and n.shift_id = s.id and n.person_id = s.person_id)
      from public.shifts s
      join public.sites t on t.org_id = s.org_id and t.id = s.site_id
      join public.people p on p.org_id = s.org_id and p.id = s.person_id
     where s.id = p_shift and s.status = 'planned';
end;
$$;

-- The DBS details for the email. Server role only: the app calls it after staff_change_notice()
-- has shown that the signed-in person may send, and puts the answer straight into the email.
create or replace function public.staff_change_notice_details(p_shift uuid)
returns table (dbs_number text, dbs_date date)
language sql stable security definer set search_path = ''
as $$
  select trim(c.reference), c.checked_on
    from public.shifts s
    join public.checks c on c.org_id = s.org_id and c.person_id = s.person_id
   where s.id = p_shift and c.type = 'dbs' and c.status = 'verified'
     and nullif(trim(c.reference), '') is not null and c.checked_on is not null
   limit 1;
$$;

-- Records that the email went. Takes the address from the site, never from the caller.
create or replace function public.record_staff_change_notice(p_shift uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v record;
begin
  select * into v from public.staff_change_notice(p_shift);   -- checks permission
  if v.shift_id is null then raise exception 'That shift has nobody on it'; end if;
  if v.contact_email is null then raise exception 'No school contact is saved for this site'; end if;
  if not v.dbs_ready then raise exception 'Their DBS check is not verified on their record'; end if;
  insert into public.staff_change_notices (org_id, site_id, shift_id, person_id, shift_date, sent_to, sent_by)
  select s.org_id, s.site_id, s.id, s.person_id, s.shift_date, v.contact_email, auth.uid()
    from public.shifts s where s.id = p_shift;
end;
$$;

revoke all on function public.staff_change_notice(uuid), public.staff_change_notice_details(uuid),
  public.record_staff_change_notice(uuid) from public, anon, authenticated;
grant execute on function public.staff_change_notice(uuid), public.record_staff_change_notice(uuid) to authenticated;
grant execute on function public.staff_change_notice_details(uuid) to service_role;
