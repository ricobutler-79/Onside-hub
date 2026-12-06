-- Onside Hub v2 — Pulse weekly booking reports
--
-- One report per site per week (Monday start), pasted from the booking website
-- and checked by the app's parser (src/lib/pulse/report-parser.ts). Totals are
-- worked out here from the stored rows, so every screen shows the same numbers.
-- Operations access only (owner or memberships.can_operations).

create table public.weekly_reports (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  site_id      uuid not null,
  week_start   date not null check (extract(isodow from week_start) = 1),
  -- [{ name, group, gross, days: [{ booked, capacity, closed? }] × 5 }]
  rows         jsonb not null check (jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) between 1 and 100
                                     and octet_length(rows::text) <= 200000),
  notes        text not null default '' check (char_length(notes) <= 4000),
  updated_by   uuid references auth.users (id),
  updated_at   timestamptz not null default now(),
  unique (site_id, week_start),
  foreign key (org_id, site_id) references public.sites (org_id, id)
);

create or replace function app.stamp_report()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_by := auth.uid(); new.updated_at := now(); return new; end; $$;
create trigger weekly_reports_stamp before insert or update on public.weekly_reports
  for each row execute function app.stamp_report();
create trigger weekly_reports_audit after insert or update or delete on public.weekly_reports
  for each row execute function audit.record();

alter table public.weekly_reports enable row level security;
create policy weekly_reports_ops on public.weekly_reports for all to authenticated
  using (app.is_operations(org_id)) with check (app.is_operations(org_id));

-- Totals per report, matching v1's summarise(): bookings, capacity (only days with a
-- capacity), bookings on days with a capacity (for occupancy), gross, full sessions.
create view public.weekly_report_totals with (security_invoker = true) as
select
  r.id, r.org_id, r.site_id, r.week_start, s.name as site_name, s.capacity_alerts,
  coalesce(sum((d.cell ->> 'booked')::int), 0)::int as bookings,
  coalesce(sum((d.cell ->> 'capacity')::int), 0)::int as capacity,
  coalesce(sum((d.cell ->> 'booked')::int) filter (where (d.cell ->> 'capacity') is not null), 0)::int as booked_with_capacity,
  coalesce(sum((d.cell ->> 'booked')::int) filter (where (d.cell ->> 'capacity') is not null
             and (d.cell ->> 'booked')::int >= (d.cell ->> 'capacity')::int), 0) as full_bookings,
  count(*) filter (where (d.cell ->> 'capacity') is not null
             and (d.cell ->> 'booked')::int >= (d.cell ->> 'capacity')::int)::int as full_sessions,
  (select coalesce(sum(round(coalesce((a ->> 'gross')::numeric, 0) * 100)), 0)
     from jsonb_array_elements(r.rows) a)::bigint as gross_pence
from public.weekly_reports r
join public.sites s on s.id = r.site_id
left join lateral (
  select day.value as cell
  from jsonb_array_elements(r.rows) a
  cross join jsonb_array_elements(a -> 'days') day
) d on true
group by r.id, s.id;
grant select on public.weekly_report_totals to authenticated;
