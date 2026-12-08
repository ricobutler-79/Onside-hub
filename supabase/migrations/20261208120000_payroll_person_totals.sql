-- Payroll by person, and confirming a whole period in one go.
--
-- payroll_person_totals adds up payroll_lines for each person in a pay period: rostered time
-- and pay, what has been worked so far, and what is confirmed. The sums are done here, not in
-- the app, and row level security on the tables underneath still applies (security invoker).
--
-- confirm_period_as_rostered confirms every worked, undecided shift in a period exactly as
-- rostered by calling confirm_shift_pay for each, so every rule in that function still holds.

create view public.payroll_person_totals with (security_invoker = true) as
select l.org_id, l.period, l.person_id, l.person_name,
  (array_agg(l.basis order by l.shift_date desc))[1] as basis,
  (array_agg(l.hourly_pence order by l.shift_date desc))[1] as hourly_pence,
  count(*)::int as shifts,
  coalesce(sum(l.scheduled_minutes), 0)::int as scheduled_minutes,
  coalesce(sum(l.scheduled_pence), 0)::bigint as scheduled_pence,
  count(*) filter (where l.shift_date <= current_date)::int as to_date_shifts,
  coalesce(sum(l.scheduled_minutes) filter (where l.shift_date <= current_date), 0)::int as to_date_minutes,
  coalesce(sum(l.scheduled_pence) filter (where l.shift_date <= current_date), 0)::bigint as to_date_pence,
  count(*) filter (where l.decision = 'confirmed')::int as confirmed_shifts,
  coalesce(sum(l.amount_pence) filter (where l.decision = 'confirmed'), 0)::bigint as confirmed_pence,
  count(*) filter (where l.decision is null and l.shift_date <= current_date)::int as to_review
from public.payroll_lines l
group by l.org_id, l.period, l.person_id, l.person_name;
revoke all on public.payroll_person_totals from public, anon;
grant select on public.payroll_person_totals to authenticated;

create or replace function public.confirm_period_as_rostered(p_org uuid, p_period text, out confirmed int, out skipped int)
language plpgsql security invoker set search_path = ''
as $$
declare v record;
begin
  confirmed := 0; skipped := 0;
  if p_org is null or not app.is_finance(p_org) then raise exception 'Payroll not found'; end if;
  for v in
    select l.shift_id, l.scheduled_minutes, l.scheduled_break, l.basis
    from public.payroll_lines l
    where l.org_id = p_org and l.period = p_period and l.decision is null and l.shift_date <= current_date
    order by l.shift_date, l.starts_at
  loop
    if v.basis is null then skipped := skipped + 1; continue; end if;
    perform public.confirm_shift_pay(v.shift_id, v.scheduled_minutes + v.scheduled_break, v.scheduled_break, null);
    confirmed := confirmed + 1;
  end loop;
end;
$$;
revoke all on function public.confirm_period_as_rostered(uuid, text) from public, anon;
grant execute on function public.confirm_period_as_rostered(uuid, text) to authenticated;
