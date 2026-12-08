-- Pulse overview: each report's bookings by day for each session (Breakfast, After school,
-- Late club), and that session's gross sales, worked out in the database from the saved rows.
-- Row level security on weekly_reports applies (security invoker).

create view public.weekly_report_sessions with (security_invoker = true) as
select r.id as report_id, r.org_id, r.site_id, r.week_start, a.value ->> 'group' as session,
  coalesce(sum((a.value -> 'days' -> 0 ->> 'booked')::int), 0)::int as mon,
  coalesce(sum((a.value -> 'days' -> 1 ->> 'booked')::int), 0)::int as tue,
  coalesce(sum((a.value -> 'days' -> 2 ->> 'booked')::int), 0)::int as wed,
  coalesce(sum((a.value -> 'days' -> 3 ->> 'booked')::int), 0)::int as thu,
  coalesce(sum((a.value -> 'days' -> 4 ->> 'booked')::int), 0)::int as fri,
  coalesce(sum(round(coalesce((a.value ->> 'gross')::numeric, 0) * 100)), 0)::bigint as gross_pence
from public.weekly_reports r
cross join lateral jsonb_array_elements(r.rows) a(value)
group by r.id, a.value ->> 'group';
revoke all on public.weekly_report_sessions from public, anon;
grant select on public.weekly_report_sessions to authenticated;
