-- Shifts whose person has asked for leave that day but has no decision yet, so the rota can
-- show them in orange. Like app.on_leave(), it answers only yes or no, and only for managers
-- who can see the rota or HR: the request itself (reason, dates) stays with HR.

create or replace function app.leave_requested(p_person uuid, p_day date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.leave_requests l
    where l.person_id = p_person and l.status = 'pending'
      and p_day between l.starts_on and l.ends_on
      and (app.is_operations(l.org_id) or app.is_hr(l.org_id)));
$$;
revoke all on function app.leave_requested(uuid, date) from public, anon;
grant execute on function app.leave_requested(uuid, date) to authenticated;

create view public.rota_leave_pending with (security_invoker = true) as
select s.id, s.org_id, s.shift_date
from public.shifts s
where s.status = 'planned' and s.person_id is not null and app.leave_requested(s.person_id, s.shift_date);
revoke all on public.rota_leave_pending from public, anon;
grant select on public.rota_leave_pending to authenticated;
