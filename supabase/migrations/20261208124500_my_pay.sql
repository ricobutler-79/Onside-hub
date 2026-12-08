-- A member of staff's own pay for a pay period (the current one by default), for the portal:
-- what is confirmed (earned), what they have worked that is not confirmed yet, what is still
-- rostered, and the total if they work every rostered shift. Worked out here from payroll_lines.
-- Security definer, limited to the caller's own shifts by app.is_self(); shifts left out of
-- payroll are not counted. Salaried staff get the hours with no amounts.

create or replace function public.my_pay(p_period text default null)
returns table (
  period text, basis public.pay_basis, hourly_pence int,
  earned_pence bigint, earned_minutes int, earned_shifts int,
  pending_pence bigint, pending_minutes int, pending_shifts int,
  upcoming_pence bigint, upcoming_minutes int, upcoming_shifts int,
  projected_pence bigint, projected_minutes int)
language sql stable security definer set search_path = ''
as $$
  select l.period,
    (array_agg(l.basis order by l.shift_date desc))[1],
    (array_agg(l.hourly_pence order by l.shift_date desc))[1],
    coalesce(sum(l.amount_pence) filter (where l.decision = 'confirmed'), 0)::bigint,
    coalesce(sum(l.worked_minutes - l.break_minutes) filter (where l.decision = 'confirmed'), 0)::int,
    count(*) filter (where l.decision = 'confirmed')::int,
    coalesce(sum(l.scheduled_pence) filter (where l.decision is null and l.shift_date <= current_date), 0)::bigint,
    coalesce(sum(l.scheduled_minutes) filter (where l.decision is null and l.shift_date <= current_date), 0)::int,
    count(*) filter (where l.decision is null and l.shift_date <= current_date)::int,
    coalesce(sum(l.scheduled_pence) filter (where l.decision is null and l.shift_date > current_date), 0)::bigint,
    coalesce(sum(l.scheduled_minutes) filter (where l.decision is null and l.shift_date > current_date), 0)::int,
    count(*) filter (where l.decision is null and l.shift_date > current_date)::int,
    (coalesce(sum(l.amount_pence) filter (where l.decision = 'confirmed'), 0)
      + coalesce(sum(l.scheduled_pence) filter (where l.decision is null), 0))::bigint,
    (coalesce(sum(l.worked_minutes - l.break_minutes) filter (where l.decision = 'confirmed'), 0)
      + coalesce(sum(l.scheduled_minutes) filter (where l.decision is null), 0))::int
  from public.payroll_lines l
  where app.is_self(l.person_id)
    and l.period = coalesce(p_period, public.pay_period(current_date))
    and l.decision is distinct from 'excluded'
  group by l.period;
$$;
revoke all on function public.my_pay(text) from public, anon;
grant execute on function public.my_pay(text) to authenticated;
