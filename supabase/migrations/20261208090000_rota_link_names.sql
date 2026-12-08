-- Names on the rota that are not linked to a staff record (shifts.provider), to review and match.
--
-- rota_unlinked lists each name with how many shifts it has. link_rota_name() puts a member of
-- staff on every shift carrying that name, skipping any that would double-book them. Both run as
-- the caller (security invoker), so row level security on shifts still decides who can do this
-- and the shifts_guard trigger still applies.

create view public.rota_unlinked with (security_invoker = true) as
select s.org_id, s.provider as name,
  count(*)::int as shifts,
  count(*) filter (where s.shift_date >= current_date)::int as upcoming,
  min(s.shift_date) as first_day, max(s.shift_date) as last_day,
  string_agg(distinct st.name, ', ' order by st.name) as sites
from public.shifts s
join public.sites st on st.id = s.site_id
where s.status = 'planned' and s.person_id is null and s.provider is not null
group by s.org_id, s.provider;
revoke all on public.rota_unlinked from public, anon;
grant select on public.rota_unlinked to authenticated;

create or replace function public.link_rota_name(p_org uuid, p_name text, p_person uuid, out linked int, out skipped int)
language plpgsql security invoker set search_path = ''
as $$
declare v public.shifts;
begin
  linked := 0; skipped := 0;
  if p_org is null or not app.is_operations(p_org) then raise exception 'Rota not found'; end if;
  if p_name is null or p_person is null then raise exception 'Choose the name and the member of staff'; end if;
  if not exists (select 1 from public.people p where p.id = p_person and p.org_id = p_org and p.status = 'active') then
    raise exception 'Only active staff can be put on the rota';
  end if;
  for v in
    select * from public.shifts s
    where s.org_id = p_org and s.status = 'planned' and s.person_id is null and s.provider = p_name
    order by s.shift_date, s.starts_at
  loop
    if exists (select 1 from public.shifts o
               where o.person_id = p_person and o.shift_date = v.shift_date and o.status = 'planned'
                 and o.starts_at < v.ends_at and v.starts_at < o.ends_at) then
      skipped := skipped + 1;
    else
      update public.shifts s set person_id = p_person, provider = null where s.id = v.id;
      linked := linked + 1;
    end if;
  end loop;
end;
$$;
revoke all on function public.link_rota_name(uuid, text, uuid) from public, anon;
grant execute on function public.link_rota_name(uuid, text, uuid) to authenticated;
