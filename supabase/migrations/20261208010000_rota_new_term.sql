-- New term: copy a week of the rota across a range of dates as a draft, check it, then publish.
--
-- A draft shift is on the rota for managers (it still stops double-booking) but staff
-- can't see it and payroll ignores it until it is published.
--
-- The three functions run as the caller (security invoker), so row level security on
-- shifts still decides who can change the rota and the shifts_guard trigger still applies.

alter table public.shifts add column is_draft boolean not null default false;
create index shifts_draft_idx on public.shifts (org_id, shift_date) where is_draft;

-- Staff see their own shifts only once published (tighter than before).
alter policy shifts_own on public.shifts
  using (status = 'planned' and not is_draft and person_id is not null and app.is_self(person_id));

/**
 * Copy the week containing p_source onto every matching weekday from p_from to p_to, as drafts.
 * Skips bank holidays, closures and school holidays. A site that already has shifts on a day is
 * left alone that day, so it is safe to run again. Someone who has left, or who already has a
 * shift at that time, is not copied: the shift is left open (needs cover). Returns shifts made.
 */
create or replace function public.copy_rota_week(p_org uuid, p_source date, p_from date, p_to date, p_site uuid default null)
returns int
language plpgsql security invoker set search_path = ''
as $$
declare
  v_monday date := date_trunc('week', p_source)::date;
  v_day date;
  v_made int;
  v_count int := 0;
begin
  if p_org is null or not app.is_operations(p_org) then raise exception 'Rota not found'; end if;
  if p_source is null or p_from is null or p_to is null then raise exception 'Choose the week to copy and the first and last day'; end if;
  if p_to < p_from or p_to - p_from > 120 then raise exception 'Choose a first and last day up to 17 weeks apart'; end if;
  if p_from <= v_monday + 6 then raise exception 'The new dates must start after the week you are copying'; end if;
  if not exists (select 1 from public.shifts s
                 where s.org_id = p_org and s.status = 'planned' and s.shift_date between v_monday and v_monday + 6
                   and (p_site is null or s.site_id = p_site)) then
    raise exception 'There are no shifts in the week you chose to copy';
  end if;

  for v_day in select d::date from generate_series(p_from, p_to, interval '1 day') d loop
    continue when exists (select 1 from public.bank_holidays b where b.org_id = p_org and b.day = v_day);
    continue when exists (select 1 from public.leave_closures c where c.org_id = p_org and v_day between c.starts_on and c.ends_on);
    continue when exists (select 1 from public.school_holidays h where h.org_id = p_org and v_day between h.starts_on and h.ends_on);

    insert into public.shifts (org_id, site_id, template_id, shift_date, starts_at, ends_at, label, person_id, break_minutes, note, is_draft)
    select s.org_id, s.site_id, s.template_id, v_day, s.starts_at, s.ends_at, s.label,
      case when s.person_id is not null
            and exists (select 1 from public.people p where p.id = s.person_id and p.status = 'active')
            and not exists (select 1 from public.shifts o
                            where o.person_id = s.person_id and o.shift_date = v_day and o.status = 'planned'
                              and o.starts_at < s.ends_at and s.starts_at < o.ends_at)
           then s.person_id end,
      s.break_minutes, s.note, true
    from public.shifts s
    where s.org_id = p_org and s.status = 'planned'
      and s.shift_date = v_monday + (extract(isodow from v_day)::int - 1)
      and (p_site is null or s.site_id = p_site)
      and not exists (select 1 from public.shifts o
                      where o.org_id = p_org and o.site_id = s.site_id and o.shift_date = v_day and o.status = 'planned');
    get diagnostics v_made = row_count;
    v_count := v_count + v_made;
  end loop;
  return v_count;
end;
$$;

/** Publish draft shifts between two dates: staff can see them and they count for payroll. */
create or replace function public.publish_rota(p_org uuid, p_from date, p_to date, p_site uuid default null)
returns int
language plpgsql security invoker set search_path = ''
as $$
declare v_count int;
begin
  if p_org is null or not app.is_operations(p_org) then raise exception 'Rota not found'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose the dates to publish'; end if;
  update public.shifts s set is_draft = false
  where s.org_id = p_org and s.is_draft and s.shift_date between p_from and p_to and (p_site is null or s.site_id = p_site);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

/** Throw away draft shifts between two dates. Published shifts are never touched. */
create or replace function public.discard_draft_rota(p_org uuid, p_from date, p_to date, p_site uuid default null)
returns int
language plpgsql security invoker set search_path = ''
as $$
declare v_count int;
begin
  if p_org is null or not app.is_operations(p_org) then raise exception 'Rota not found'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose the dates to discard'; end if;
  delete from public.shifts s
  where s.org_id = p_org and s.is_draft and s.shift_date between p_from and p_to and (p_site is null or s.site_id = p_site);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.copy_rota_week(uuid, date, date, date, uuid) from public, anon;
revoke all on function public.publish_rota(uuid, date, date, uuid) from public, anon;
revoke all on function public.discard_draft_rota(uuid, date, date, uuid) from public, anon;
grant execute on function public.copy_rota_week(uuid, date, date, date, uuid) to authenticated;
grant execute on function public.publish_rota(uuid, date, date, uuid) to authenticated;
grant execute on function public.discard_draft_rota(uuid, date, date, uuid) to authenticated;

-- Draft weeks at a glance, for the New term page (row level security on shifts applies).
create view public.rota_draft_weeks with (security_invoker = true) as
select s.org_id, date_trunc('week', s.shift_date)::date as week_start,
  count(*)::int as shifts,
  count(*) filter (where s.person_id is null)::int as open_shifts,
  count(distinct s.site_id)::int as sites
from public.shifts s
where s.is_draft and s.status = 'planned'
group by s.org_id, date_trunc('week', s.shift_date)::date;
revoke all on public.rota_draft_weeks from public, anon;
grant select on public.rota_draft_weeks to authenticated;

-- Payroll ignores drafts.
create or replace view public.payroll_lines with (security_invoker = true) as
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
where s.status = 'planned' and not s.is_draft;

create or replace function app.payroll_shift(p_shift uuid)
returns public.shifts language plpgsql stable security definer set search_path = ''
as $$
declare v_shift public.shifts;
begin
  select * into v_shift from public.shifts where id = p_shift;
  if not found or not app.is_finance(v_shift.org_id) then raise exception 'Shift not found'; end if;
  if v_shift.person_id is null or v_shift.status <> 'planned' then raise exception 'Only worked shifts go to payroll'; end if;
  if v_shift.is_draft then raise exception 'This shift is still a draft. Publish the rota first'; end if;
  if app.period_locked(v_shift.org_id, public.pay_period(v_shift.shift_date)) then
    raise exception 'This pay period has been handed over. Reopen it to make changes';
  end if;
  return v_shift;
end;
$$;
