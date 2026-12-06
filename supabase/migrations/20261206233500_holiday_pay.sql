-- Onside Hub v2 — holiday pay and one-step leave year set-up
--
-- Holiday pay for hourly staff is 12.07% of the pay for hours worked, worked out here and
-- frozen on each confirmed shift (payroll_entries), never in the app. Each person has a method:
--   rolled_up  paid with the shift, in the same pay period (the default for hourly staff)
--   termly     built up and paid in the December, April and August pay periods, for the
--              months before: Sep–Dec in December, Jan–Apr in April, May–Aug in August
--   none       no holiday pay line (salaried staff, or hourly staff who book paid leave)
-- Salaried staff have no shift pay, so never get a holiday pay line; they book leave as usual.
--
-- Leave years: start_leave_year() creates the year and gives every active member of staff who
-- had an allowance last year the same working days and term-time setting, with the allowance
-- worked out pro rata from the new year's full-time days.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create type public.holiday_pay_method as enum ('rolled_up', 'termly', 'none');

create table public.holiday_pay_settings (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  person_id   uuid not null unique,
  method      public.holiday_pay_method not null,
  updated_by  uuid references auth.users (id),
  updated_at  timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);

create or replace function app.stamp_holiday_setting()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
create trigger holiday_pay_settings_stamp before insert or update on public.holiday_pay_settings
  for each row execute function app.stamp_holiday_setting();
create trigger holiday_pay_settings_audit after insert or update or delete on public.holiday_pay_settings
  for each row execute function audit.record();

alter table public.holiday_pay_settings enable row level security;
create policy holiday_pay_settings_finance on public.holiday_pay_settings for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));

-- The pay period termly holiday pay is paid in: "2026-10" → "2026-12", "2027-02" → "2027-04".
create or replace function public.holiday_payout_period(p_period text)
returns text language sql immutable set search_path = ''
as $$
  select left(p_period, 5) || case when right(p_period, 2)::int between 9 and 12 then '12'
                                   when right(p_period, 2)::int between 1 and 4 then '04'
                                   else '08' end;
$$;

-- ---------------------------------------------------------------------------
-- Holiday pay frozen on each confirmed shift
-- ---------------------------------------------------------------------------
alter table public.payroll_entries
  add column holiday_method   public.holiday_pay_method,
  add column holiday_rate_bp  smallint check (holiday_rate_bp between 0 and 10000),   -- 1207 = 12.07%
  add column holiday_pence    bigint check (holiday_pence >= 0),
  add column holiday_period   text check (holiday_period ~ '^\d{4}-(0[1-9]|1[0-2])$');
create index payroll_entries_holiday_period_idx on public.payroll_entries (org_id, holiday_period) where holiday_pence > 0;

create or replace function app.entry_holiday_pay()
returns trigger language plpgsql set search_path = ''
as $$
declare v_method public.holiday_pay_method;
begin
  -- Holiday pay already paid out in a handed-over period can't change from here.
  if tg_op in ('UPDATE', 'DELETE') and old.holiday_pence > 0 and old.holiday_period <> old.period
     and app.period_locked(old.org_id, old.holiday_period) then
    raise exception 'Holiday pay for this shift was paid in the % pay period, which has been handed over', old.holiday_period;
  end if;
  if tg_op = 'DELETE' then return old; end if;

  new.holiday_method := null;
  new.holiday_rate_bp := null;
  new.holiday_pence := null;
  new.holiday_period := null;
  if new.status = 'confirmed' and new.basis = 'hourly' and new.amount_pence is not null then
    select h.method into v_method
    from public.holiday_pay_settings h join public.shifts s on s.person_id = h.person_id
    where s.id = new.shift_id;
    new.holiday_method := coalesce(v_method, 'rolled_up');
    if new.holiday_method <> 'none' then
      new.holiday_rate_bp := 1207;
      new.holiday_pence := round(new.amount_pence * 1207 / 10000.0)::bigint;
      new.holiday_period := case when new.holiday_method = 'termly'
                                 then public.holiday_payout_period(new.period) else new.period end;
      if new.holiday_period <> new.period and app.period_locked(new.org_id, new.holiday_period) then
        raise exception 'The % pay period, when this shift''s holiday pay is paid, has been handed over. Reopen it first', new.holiday_period;
      end if;
    end if;
  end if;
  return new;
end;
$$;
create trigger payroll_entries_holiday before insert or update or delete on public.payroll_entries
  for each row execute function app.entry_holiday_pay();

-- Changing someone's method re-works holiday pay on their confirmed shifts in periods not yet handed over
-- (and whose holiday pay hasn't been paid in a handed-over period). Earlier periods are left as paid.
create or replace function app.rework_holiday_pay()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.payroll_entries e set status = e.status
  from public.shifts s
  where s.id = e.shift_id and s.person_id = new.person_id and e.status = 'confirmed'
    and not app.period_locked(e.org_id, e.period)
    and (e.holiday_period is null or not app.period_locked(e.org_id, e.holiday_period));
  return null;
end;
$$;
create trigger holiday_pay_settings_rework after insert or update on public.holiday_pay_settings
  for each row execute function app.rework_holiday_pay();
revoke all on function app.rework_holiday_pay() from public, anon, authenticated;

-- Work out holiday pay for confirmed shifts in periods not yet handed over.
update public.payroll_entries e set status = e.status
where e.status = 'confirmed' and not app.period_locked(e.org_id, e.period);

-- Holiday pay per person and pay period it's paid in (finance access, through payroll_entries).
create view public.holiday_pay_lines with (security_invoker = true) as
select e.org_id, s.person_id, p.first_name || ' ' || p.last_name as person_name,
  e.holiday_period as period, e.holiday_method as method, max(e.holiday_rate_bp)::int as rate_bp,
  min(e.period) as from_period, max(e.period) as to_period,
  count(*)::int as shift_count,
  sum(e.amount_pence)::bigint as earnings_pence,
  sum(e.holiday_pence)::bigint as holiday_pence
from public.payroll_entries e
join public.shifts s on s.id = e.shift_id
join public.people p on p.id = s.person_id
where e.status = 'confirmed' and e.holiday_pence > 0
group by e.org_id, s.person_id, p.first_name, p.last_name, e.holiday_period, e.holiday_method;
grant select on public.holiday_pay_lines to authenticated;

/** A member of staff's own holiday pay, by the pay period it is (or will be) paid in. */
create or replace function public.my_holiday_pay()
returns table (period text, method public.holiday_pay_method, rate_bp int, from_period text, to_period text,
               earnings_pence bigint, holiday_pence bigint, handed_over boolean)
language sql stable security definer set search_path = ''
as $$
  select e.holiday_period, e.holiday_method, max(e.holiday_rate_bp)::int, min(e.period), max(e.period),
    sum(e.amount_pence)::bigint, sum(e.holiday_pence)::bigint, app.period_locked(e.org_id, e.holiday_period)
  from public.payroll_entries e
  join public.shifts s on s.id = e.shift_id
  where e.status = 'confirmed' and e.holiday_pence > 0 and app.is_self(s.person_id)
  group by e.org_id, e.holiday_period, e.holiday_method
  order by e.holiday_period desc;
$$;
revoke all on function public.my_holiday_pay() from public, anon;
grant execute on function public.my_holiday_pay() to authenticated;

-- ---------------------------------------------------------------------------
-- Handover totals include holiday pay paid in the period
-- ---------------------------------------------------------------------------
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
  select p_org, p_period,
    count(*) filter (where e.period = p_period),
    coalesce(sum(e.amount_pence) filter (where e.period = p_period), 0)
      + coalesce(sum(e.holiday_pence) filter (where e.holiday_period = p_period), 0),
    p_sha256, auth.uid()
  from public.payroll_entries e
  where e.org_id = p_org and e.status = 'confirmed' and (e.period = p_period or e.holiday_period = p_period)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- One-step leave year
-- ---------------------------------------------------------------------------
/**
 * HR creates a leave year and, in the same step, gives every active member of staff who had an
 * allowance in an earlier year the same working days and term-time setting. Allowances are pro
 * rata of the new full-time days; carry-over starts at 0. Returns the new year's id.
 */
create or replace function public.start_leave_year(p_org uuid, p_starts_on date, p_full_time_days numeric, p_full_time_week int)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_year uuid;
begin
  if not app.is_hr(p_org) then raise exception 'Only an HR manager or owner can set up leave years' using errcode = '42501'; end if;
  insert into public.leave_years (org_id, starts_on, full_time_days, full_time_week)
  values (p_org, p_starts_on, p_full_time_days, p_full_time_week)
  returning id into v_year;
  perform public.copy_leave_allowances(v_year);
  return v_year;
end;
$$;

/** Give active staff with no allowance in this year the working pattern from their latest earlier year. */
create or replace function public.copy_leave_allowances(p_year uuid)
returns int language plpgsql security definer set search_path = ''
as $$
declare v_org uuid; v_starts date; v_count int;
begin
  select org_id, starts_on into v_org, v_starts from public.leave_years where id = p_year;
  if v_org is null or not app.is_hr(v_org) then raise exception 'Leave year not found' using errcode = '42501'; end if;
  insert into public.staff_leave_years (org_id, person_id, leave_year_id, working_days, term_time_only)
  select distinct on (s.person_id) v_org, s.person_id, p_year, s.working_days, s.term_time_only
  from public.staff_leave_years s
  join public.leave_years y on y.id = s.leave_year_id
  join public.people p on p.id = s.person_id
  where s.org_id = v_org and y.starts_on < v_starts and p.status = 'active'
    and not exists (select 1 from public.staff_leave_years n where n.person_id = s.person_id and n.leave_year_id = p_year)
  order by s.person_id, y.starts_on desc;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.start_leave_year(uuid, date, numeric, int), public.copy_leave_allowances(uuid) from public, anon;
grant execute on function public.start_leave_year(uuid, date, numeric, int), public.copy_leave_allowances(uuid) to authenticated;
