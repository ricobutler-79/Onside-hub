-- Onside Hub v2 — rota, payroll and payroll handover
--
-- Rota (operations access):
--   session_templates  the regular sessions at each site, e.g. "Breakfast Club, Mon 07:30–08:45, 2 staff"
--   session_staff      who normally works a session
--   shifts             dated shifts, made from templates (generate_shifts) or added by hand;
--                      a shift with no person is open and needs cover
--   rota_cover         view: shifts that are open, or whose person is on approved leave
-- Staff see their own planned shifts in the Onside portal.
--
-- Payroll (finance access):
--   pay_rates          hourly or salaried, from a date (a history; never edited)
--   payroll_entries    a decision on a worked shift: confirmed (with actual minutes and the
--                      pay worked out and frozen) or excluded (with a reason)
--   payroll_handovers  a pay period sent to the payroll provider; locks that period
--   payroll_settings   where new-starter payroll requests go
--   payroll_requests   record of each new-starter request sent
-- Pay periods run from the 26th to the 25th, named by the month they end in.

-- ---------------------------------------------------------------------------
-- Names for rota and payroll
-- ---------------------------------------------------------------------------
-- Managers with operations or finance access can read current staff (not applicants).
create policy people_operations_read on public.people for select to authenticated
  using ((app.is_operations(org_id) or app.is_finance(org_id)) and status <> 'applicant');

-- ---------------------------------------------------------------------------
-- Rota
-- ---------------------------------------------------------------------------
create type public.session_runs as enum ('term_time', 'holidays', 'every_week');

create table public.session_templates (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  site_id       uuid not null,
  name          text not null check (char_length(name) between 1 and 80),
  weekday       smallint not null check (weekday between 1 and 7),   -- 1 = Monday
  starts_at     time not null,
  ends_at       time not null,
  staff_needed  smallint not null default 1 check (staff_needed between 1 and 20),
  runs          public.session_runs not null default 'term_time',
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (org_id, id),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade
);

create table public.session_staff (
  org_id       uuid not null,
  template_id  uuid not null,
  person_id    uuid not null,
  primary key (template_id, person_id),
  foreign key (org_id, template_id) references public.session_templates (org_id, id) on delete cascade,
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);

create table public.shifts (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  site_id        uuid not null,
  template_id    uuid,
  shift_date     date not null,
  starts_at      time not null,
  ends_at        time not null,
  label          text not null check (char_length(label) between 1 and 80),
  person_id      uuid,                                      -- null = open, needs cover
  break_minutes  smallint not null default 0 check (break_minutes between 0 and 240),
  status         text not null default 'planned' check (status in ('planned', 'cancelled')),
  note           text check (char_length(note) <= 500),
  updated_by     uuid references auth.users (id),
  updated_at     timestamptz not null default now(),
  check (ends_at > starts_at),
  check (break_minutes < extract(epoch from ends_at - starts_at) / 60),
  unique (org_id, id),
  foreign key (org_id, site_id) references public.sites (org_id, id),
  foreign key (org_id, template_id) references public.session_templates (org_id, id) on delete set null (template_id),
  foreign key (org_id, person_id) references public.people (org_id, id)
);
create index shifts_org_date_idx on public.shifts (org_id, shift_date);
create index shifts_person_date_idx on public.shifts (person_id, shift_date) where person_id is not null;
create index shifts_template_date_idx on public.shifts (template_id, shift_date);

-- ---------------------------------------------------------------------------
-- Payroll tables (the shift guard below refers to payroll_entries)
-- ---------------------------------------------------------------------------
create type public.pay_basis as enum ('hourly', 'salary');

create table public.pay_rates (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  person_id     uuid not null,
  from_date     date not null,
  basis         public.pay_basis not null,
  hourly_pence  int check (hourly_pence between 1 and 100000),
  reason        text check (char_length(reason) <= 300),
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  check ((basis = 'hourly') = (hourly_pence is not null)),
  unique (person_id, from_date),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create trigger pay_rates_stamp before insert on public.pay_rates
  for each row execute function app.stamp_rate();

-- "YYYY-MM" pay period for a date: 26 Nov – 25 Dec is "2026-12".
create or replace function public.pay_period(p_day date)
returns text language sql immutable set search_path = ''
as $$ select to_char(case when extract(day from p_day) >= 26 then p_day + interval '1 month' else p_day end, 'YYYY-MM'); $$;

create table public.payroll_entries (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  shift_id        uuid not null unique,
  period          text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status          text not null check (status in ('confirmed', 'excluded')),
  worked_minutes  int check (worked_minutes between 0 and 1440),
  break_minutes   int check (break_minutes between 0 and 1440),
  basis           public.pay_basis,
  hourly_pence    int,
  amount_pence    bigint,                 -- frozen when confirmed; null for salaried staff
  reason          text check (char_length(reason) <= 500),
  decided_by      uuid references auth.users (id),
  decided_at      timestamptz not null default now(),
  check (status = 'excluded' or (worked_minutes is not null and break_minutes is not null and basis is not null)),
  foreign key (org_id, shift_id) references public.shifts (org_id, id)
);
create index payroll_entries_period_idx on public.payroll_entries (org_id, period);

create table public.payroll_handovers (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations (id) on delete cascade,
  period          text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  line_count      int not null,
  total_pence     bigint not null,
  csv_sha256      text not null check (csv_sha256 ~ '^[0-9a-f]{64}$'),
  handed_over_by  uuid references auth.users (id),
  handed_over_at  timestamptz not null default now(),
  reopened_by     uuid references auth.users (id),
  reopened_at     timestamptz,
  reopen_reason   text check (char_length(reopen_reason) <= 500)
);
create unique index payroll_handovers_open_idx on public.payroll_handovers (org_id, period) where reopened_at is null;

create table public.payroll_settings (
  org_id         uuid primary key references public.organisations (id) on delete cascade,
  payroll_email  text check (payroll_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(payroll_email) <= 254),
  updated_at     timestamptz not null default now()
);

create table public.payroll_requests (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  person_id  uuid not null,
  sent_to    text not null check (char_length(sent_to) <= 254),
  note       text check (char_length(note) <= 500),
  sent_by    uuid references auth.users (id) default auth.uid(),
  sent_at    timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);

create or replace function app.period_locked(p_org uuid, p_period text)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.payroll_handovers h
                     where h.org_id = p_org and h.period = p_period and h.reopened_at is null); $$;

-- ---------------------------------------------------------------------------
-- Shift rules
-- ---------------------------------------------------------------------------
create or replace function app.guard_shift()
returns trigger language plpgsql set search_path = ''
as $$
declare v_entry boolean;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_entry := exists (select 1 from public.payroll_entries e where e.shift_id = old.id);
    if v_entry and (tg_op = 'DELETE' or
        (new.shift_date, new.starts_at, new.ends_at, new.person_id, new.break_minutes, new.status, new.site_id)
        is distinct from (old.shift_date, old.starts_at, old.ends_at, old.person_id, old.break_minutes, old.status, old.site_id)) then
      raise exception 'Pay for this shift has been confirmed or excluded. Clear it in payroll before changing the shift';
    end if;
    if tg_op = 'DELETE' then return old; end if;
  end if;

  if new.person_id is not null and new.status = 'planned' then
    if not exists (select 1 from public.people p where p.id = new.person_id and p.status = 'active') then
      raise exception 'Only active staff can be put on the rota';
    end if;
    if exists (select 1 from public.shifts s
               where s.person_id = new.person_id and s.shift_date = new.shift_date and s.status = 'planned'
                 and s.id <> new.id and s.starts_at < new.ends_at and new.starts_at < s.ends_at) then
      raise exception 'That person already has a shift at that time';
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
create trigger shifts_guard before insert or update or delete on public.shifts
  for each row execute function app.guard_shift();

-- Is the person on approved leave that day? Only answered for managers who can see the rota.
create or replace function app.on_leave(p_person uuid, p_day date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.leave_requests l
    where l.person_id = p_person and l.status = 'approved'
      and p_day between l.starts_on and l.ends_on
      and (app.is_operations(l.org_id) or app.is_hr(l.org_id)));
$$;
grant execute on function app.on_leave(uuid, date) to authenticated;

create view public.rota_cover with (security_invoker = true) as
select s.id, s.org_id, s.site_id, st.name as site_name, s.shift_date, s.starts_at, s.ends_at, s.label, s.person_id,
  case when s.person_id is null then 'open' else 'on_leave' end as reason
from public.shifts s
join public.sites st on st.id = s.site_id
where s.status = 'planned'
  and (s.person_id is null or app.on_leave(s.person_id, s.shift_date));
grant select on public.rota_cover to authenticated;

/**
 * Make shifts from the site's session templates for a date range (up to 120 days).
 * Skips bank holidays and closures; term-time sessions skip school holidays and
 * holiday sessions run only in them. Regular staff are rostered first (if active
 * and free), then open shifts make up the numbers. Dates a template has already
 * been rostered for are left alone, so it's safe to run again.
 */
create or replace function public.generate_shifts(p_site uuid, p_from date, p_to date)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_day date;
  v_template public.session_templates;
  v_holiday boolean;
  v_person uuid;
  v_filled int;
  v_count int := 0;
begin
  select org_id into v_org from public.sites where id = p_site;
  if v_org is null or not app.is_operations(v_org) then raise exception 'Site not found'; end if;
  if p_to < p_from or p_to - p_from > 120 then raise exception 'Choose up to 120 days at a time'; end if;

  for v_day in select d::date from generate_series(p_from, p_to, interval '1 day') d loop
    continue when exists (select 1 from public.bank_holidays b where b.org_id = v_org and b.day = v_day);
    continue when exists (select 1 from public.leave_closures c where c.org_id = v_org and v_day between c.starts_on and c.ends_on);
    v_holiday := exists (select 1 from public.school_holidays h where h.org_id = v_org and v_day between h.starts_on and h.ends_on);

    for v_template in
      select * from public.session_templates t
      where t.site_id = p_site and t.is_active and t.weekday = extract(isodow from v_day)
        and (t.runs = 'every_week' or (t.runs = 'term_time' and not v_holiday) or (t.runs = 'holidays' and v_holiday))
        and not exists (select 1 from public.shifts s where s.template_id = t.id and s.shift_date = v_day)
    loop
      v_filled := 0;
      for v_person in
        select ss.person_id from public.session_staff ss join public.people p on p.id = ss.person_id
        where ss.template_id = v_template.id and p.status = 'active'
          and not exists (select 1 from public.shifts s where s.person_id = ss.person_id and s.shift_date = v_day
                          and s.status = 'planned' and s.starts_at < v_template.ends_at and v_template.starts_at < s.ends_at)
        order by p.last_name, p.first_name
        limit v_template.staff_needed
      loop
        insert into public.shifts (org_id, site_id, template_id, shift_date, starts_at, ends_at, label, person_id)
        values (v_org, p_site, v_template.id, v_day, v_template.starts_at, v_template.ends_at, v_template.name, v_person);
        v_filled := v_filled + 1;
      end loop;
      for i in 1 .. (v_template.staff_needed - v_filled) loop
        insert into public.shifts (org_id, site_id, template_id, shift_date, starts_at, ends_at, label)
        values (v_org, p_site, v_template.id, v_day, v_template.starts_at, v_template.ends_at, v_template.name);
      end loop;
      v_count := v_count + v_template.staff_needed;
    end loop;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Payroll lines and decisions
-- ---------------------------------------------------------------------------
create view public.payroll_lines with (security_invoker = true) as
select s.id as shift_id, s.org_id, s.site_id, st.name as site_name, s.shift_date, public.pay_period(s.shift_date) as period,
  s.starts_at, s.ends_at, s.label, s.person_id, p.first_name || ' ' || p.last_name as person_name,
  (extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes as scheduled_minutes,
  s.break_minutes as scheduled_break,
  r.basis, r.hourly_pence,
  case when r.basis = 'hourly'
       then round(((extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes) * r.hourly_pence / 60.0)::bigint
  end as scheduled_pence,
  e.status as decision, e.worked_minutes, e.break_minutes, e.amount_pence, e.reason, e.decided_at
from public.shifts s
join public.sites st on st.id = s.site_id
join public.people p on p.id = s.person_id
left join lateral (
  select pr.basis, pr.hourly_pence from public.pay_rates pr
  where pr.person_id = s.person_id and pr.from_date <= s.shift_date
  order by pr.from_date desc limit 1
) r on true
left join public.payroll_entries e on e.shift_id = s.id
where s.status = 'planned';
grant select on public.payroll_lines to authenticated;

create or replace function app.payroll_shift(p_shift uuid)
returns public.shifts language plpgsql stable security definer set search_path = ''
as $$
declare v_shift public.shifts;
begin
  select * into v_shift from public.shifts where id = p_shift;
  if not found or not app.is_finance(v_shift.org_id) then raise exception 'Shift not found'; end if;
  if v_shift.person_id is null or v_shift.status <> 'planned' then raise exception 'Only worked shifts go to payroll'; end if;
  if app.period_locked(v_shift.org_id, public.pay_period(v_shift.shift_date)) then
    raise exception 'This pay period has been handed over. Reopen it to make changes';
  end if;
  return v_shift;
end;
$$;

/** Confirm a worked shift. Pay is worked out from the rate in force that day and frozen. */
create or replace function public.confirm_shift_pay(p_shift uuid, p_worked int, p_break int, p_reason text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_shift public.shifts := app.payroll_shift(p_shift);
  v_rate public.pay_rates;
  v_scheduled int;
begin
  if v_shift.shift_date > current_date then raise exception 'You can only confirm shifts that have happened'; end if;
  if p_worked is null or p_break is null or p_worked < 1 or p_worked > 1440 or p_break < 0 or p_break >= p_worked then
    raise exception 'Enter the minutes worked and the unpaid break';
  end if;
  select * into v_rate from public.pay_rates r
   where r.person_id = v_shift.person_id and r.from_date <= v_shift.shift_date
   order by r.from_date desc limit 1;
  if not found then raise exception 'Set this person''s pay rate first'; end if;
  v_scheduled := (extract(epoch from v_shift.ends_at - v_shift.starts_at) / 60)::int;
  if (p_worked <> v_scheduled or p_break <> v_shift.break_minutes) and char_length(coalesce(trim(p_reason), '')) < 3 then
    raise exception 'Say why the time differs from the rota';
  end if;

  insert into public.payroll_entries
    (org_id, shift_id, period, status, worked_minutes, break_minutes, basis, hourly_pence, amount_pence, reason, decided_by)
  values (v_shift.org_id, v_shift.id, public.pay_period(v_shift.shift_date), 'confirmed', p_worked, p_break,
    v_rate.basis, v_rate.hourly_pence,
    case when v_rate.basis = 'hourly' then round((p_worked - p_break) * v_rate.hourly_pence / 60.0)::bigint end,
    nullif(trim(coalesce(p_reason, '')), ''), auth.uid())
  on conflict (shift_id) do update set
    status = excluded.status, worked_minutes = excluded.worked_minutes, break_minutes = excluded.break_minutes,
    basis = excluded.basis, hourly_pence = excluded.hourly_pence, amount_pence = excluded.amount_pence,
    reason = excluded.reason, decided_by = excluded.decided_by, decided_at = now();
end;
$$;

create or replace function public.exclude_shift_pay(p_shift uuid, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_shift public.shifts := app.payroll_shift(p_shift);
begin
  if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'Say why this shift isn''t being paid'; end if;
  insert into public.payroll_entries (org_id, shift_id, period, status, reason, decided_by)
  values (v_shift.org_id, v_shift.id, public.pay_period(v_shift.shift_date), 'excluded', trim(p_reason), auth.uid())
  on conflict (shift_id) do update set
    status = 'excluded', worked_minutes = null, break_minutes = null, basis = null, hourly_pence = null,
    amount_pence = null, reason = excluded.reason, decided_by = excluded.decided_by, decided_at = now();
end;
$$;

create or replace function public.clear_shift_pay(p_shift uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_shift public.shifts := app.payroll_shift(p_shift);
begin
  delete from public.payroll_entries where shift_id = v_shift.id;
end;
$$;

/**
 * Hand a pay period to the payroll provider. Every worked shift in the period must
 * be confirmed or excluded first. The app sends the CSV; its fingerprint is kept
 * here, and the period is locked until an owner reopens it.
 */
create or replace function public.hand_over_payroll(p_org uuid, p_period text, p_sha256 text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_start date; v_end date; v_waiting int; v_id uuid;
begin
  if not app.is_finance(p_org) then raise exception 'Not allowed'; end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Choose a pay period'; end if;
  if app.period_locked(p_org, p_period) then raise exception 'This period has already been handed over'; end if;
  v_end := (p_period || '-25')::date;
  v_start := (v_end - interval '1 month' + interval '1 day')::date;
  if v_end >= current_date then raise exception 'Hand over a pay period once it has ended'; end if;

  select count(*) into v_waiting
  from public.shifts s left join public.payroll_entries e on e.shift_id = s.id
  where s.org_id = p_org and s.status = 'planned' and s.person_id is not null
    and s.shift_date between v_start and v_end and e.id is null;
  if v_waiting > 0 then
    raise exception '% shift% still need confirming or excluding', v_waiting, case when v_waiting = 1 then '' else 's' end;
  end if;

  insert into public.payroll_handovers (org_id, period, line_count, total_pence, csv_sha256, handed_over_by)
  select p_org, p_period, count(*), coalesce(sum(e.amount_pence), 0), p_sha256, auth.uid()
  from public.payroll_entries e where e.org_id = p_org and e.period = p_period and e.status = 'confirmed'
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.reopen_payroll(p_handover uuid, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_org uuid;
begin
  select org_id into v_org from public.payroll_handovers where id = p_handover and reopened_at is null;
  if v_org is null or not app.is_owner(v_org) then raise exception 'Only the owner can reopen a handed-over period'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 5 then raise exception 'Say why the period is being reopened'; end if;
  update public.payroll_handovers set reopened_at = now(), reopened_by = auth.uid(), reopen_reason = trim(p_reason)
   where id = p_handover;
end;
$$;

revoke all on function public.generate_shifts(uuid, date, date), public.confirm_shift_pay(uuid, int, int, text),
  public.exclude_shift_pay(uuid, text), public.clear_shift_pay(uuid), public.hand_over_payroll(uuid, text, text),
  public.reopen_payroll(uuid, text) from public, anon;
grant execute on function public.generate_shifts(uuid, date, date), public.confirm_shift_pay(uuid, int, int, text),
  public.exclude_shift_pay(uuid, text), public.clear_shift_pay(uuid), public.hand_over_payroll(uuid, text, text),
  public.reopen_payroll(uuid, text) to authenticated;
revoke all on function app.payroll_shift(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.session_templates enable row level security;
alter table public.session_staff     enable row level security;
alter table public.shifts            enable row level security;
alter table public.pay_rates         enable row level security;
alter table public.payroll_entries   enable row level security;
alter table public.payroll_handovers enable row level security;
alter table public.payroll_settings  enable row level security;
alter table public.payroll_requests  enable row level security;

create policy session_templates_ops on public.session_templates for all to authenticated
  using (app.is_operations(org_id)) with check (app.is_operations(org_id));
create policy session_staff_ops on public.session_staff for all to authenticated
  using (app.is_operations(org_id)) with check (app.is_operations(org_id));

create policy shifts_ops on public.shifts for all to authenticated
  using (app.is_operations(org_id)) with check (app.is_operations(org_id));
create policy shifts_finance_read on public.shifts for select to authenticated
  using (app.is_finance(org_id));
create policy shifts_own on public.shifts for select to authenticated
  using (status = 'planned' and person_id is not null and app.is_self(person_id));

create policy pay_rates_finance on public.pay_rates for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
revoke update on public.pay_rates from authenticated, anon;

create policy payroll_entries_finance on public.payroll_entries for select to authenticated
  using (app.is_finance(org_id));
revoke insert, update, delete on public.payroll_entries from authenticated, anon;

create policy payroll_handovers_finance on public.payroll_handovers for select to authenticated
  using (app.is_finance(org_id));
revoke insert, update, delete on public.payroll_handovers from authenticated, anon;

create policy payroll_settings_finance on public.payroll_settings for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));

create policy payroll_requests_finance on public.payroll_requests for select to authenticated
  using (app.is_finance(org_id));
create policy payroll_requests_send on public.payroll_requests for insert to authenticated
  with check (app.is_finance(org_id) and sent_by = auth.uid());
revoke update, delete on public.payroll_requests from authenticated, anon;

create trigger session_templates_audit after insert or update or delete on public.session_templates for each row execute function audit.record();
create trigger session_staff_audit after insert or update or delete on public.session_staff for each row execute function audit.record();
create trigger shifts_audit after insert or update or delete on public.shifts for each row execute function audit.record();
create trigger pay_rates_audit after insert or update or delete on public.pay_rates for each row execute function audit.record();
create trigger payroll_entries_audit after insert or update or delete on public.payroll_entries for each row execute function audit.record();
create trigger payroll_handovers_audit after insert or update on public.payroll_handovers for each row execute function audit.record();
create trigger payroll_settings_audit after insert or update on public.payroll_settings for each row execute function audit.record();
create trigger payroll_requests_audit after insert on public.payroll_requests for each row execute function audit.record();
