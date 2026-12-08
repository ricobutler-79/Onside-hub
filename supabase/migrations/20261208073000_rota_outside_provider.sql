-- A session covered by a name that is not a staff record: an outside provider (for example a
-- dance company that runs one club) or someone not on the hub yet.
-- It sits on the rota so everyone can see who is running it, but it has no member of staff:
-- it never needs cover and payroll never sees it (payroll lines need a person).

alter table public.shifts
  add column if not exists provider text check (provider is null or char_length(btrim(provider)) between 1 and 80);

-- Needs cover: nobody on it and no outside provider, or its person is on approved leave.
create or replace view public.rota_cover with (security_invoker = true) as
select s.id, s.org_id, s.site_id, st.name as site_name, s.shift_date, s.starts_at, s.ends_at, s.label, s.person_id,
  case when s.person_id is null then 'open' else 'on_leave' end as reason
from public.shifts s
join public.sites st on st.id = s.site_id
where s.status = 'planned'
  and ((s.person_id is null and s.provider is null) or app.on_leave(s.person_id, s.shift_date));
