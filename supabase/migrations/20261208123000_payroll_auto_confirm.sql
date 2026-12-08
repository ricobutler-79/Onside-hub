-- Confirm worked shifts automatically at 7pm (UK time) each day.
--
-- app.auto_confirm_payroll() confirms, exactly as rostered, every shift up to and including today
-- that payroll has not yet decided: the same figures confirm_shift_pay would write, taken from
-- payroll_lines. It leaves alone shifts with no pay rate, shifts whose person is on approved
-- leave that day, and pay periods already handed over. Anyone with finance access can still
-- change, clear or leave out a shift afterwards, until the period is handed over.
--
-- It is run by pg_cron inside the database, so no key or outside service is involved. The job
-- fires at 18:00 and 19:00 UTC; the function only acts when it is 7pm in the UK, so it stays at
-- 7pm through summer time. Nobody can call it through the API.

create extension if not exists pg_cron with schema pg_catalog;

create or replace function app.auto_confirm_payroll(p_force boolean default false)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_count int;
begin
  if not p_force and extract(hour from now() at time zone 'Europe/London') <> 19 then return 0; end if;

  insert into public.payroll_entries
    (org_id, shift_id, period, status, worked_minutes, break_minutes, basis, hourly_pence, amount_pence, reason, decided_by)
  select l.org_id, l.shift_id, l.period, 'confirmed', l.scheduled_minutes + l.scheduled_break, l.scheduled_break,
    l.basis, l.hourly_pence, l.scheduled_pence, null, null
  from public.payroll_lines l
  where l.decision is null and l.basis is not null and l.shift_date <= v_today
    and not app.period_locked(l.org_id, l.period)
    and not exists (select 1 from public.leave_requests q
                    where q.person_id = l.person_id and q.status = 'approved' and l.shift_date between q.starts_on and q.ends_on)
  on conflict (shift_id) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function app.auto_confirm_payroll(boolean) from public, anon, authenticated;

select cron.schedule('payroll-auto-confirm', '0 18,19 * * *', 'select app.auto_confirm_payroll()');
