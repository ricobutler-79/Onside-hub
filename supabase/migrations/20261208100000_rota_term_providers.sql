-- New term and names that aren't staff: a draft week doesn't count a named shift as needing
-- cover, and copying a week keeps the name and whether it is a confirmed outside provider.

create or replace view public.rota_draft_weeks with (security_invoker = true) as
select s.org_id, date_trunc('week', s.shift_date)::date as week_start,
  count(*)::int as shifts,
  count(*) filter (where s.person_id is null and s.provider is null)::int as open_shifts,
  count(distinct s.site_id)::int as sites
from public.shifts s
where s.is_draft and s.status = 'planned'
group by s.org_id, date_trunc('week', s.shift_date)::date;

-- Copying a week keeps the outside provider.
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

    insert into public.shifts (org_id, site_id, template_id, shift_date, starts_at, ends_at, label, person_id, provider, provider_confirmed, break_minutes, note, is_draft)
    select s.org_id, s.site_id, s.template_id, v_day, s.starts_at, s.ends_at, s.label,
      case when s.person_id is not null
            and exists (select 1 from public.people p where p.id = s.person_id and p.status = 'active')
            and not exists (select 1 from public.shifts o
                            where o.person_id = s.person_id and o.shift_date = v_day and o.status = 'planned'
                              and o.starts_at < s.ends_at and s.starts_at < o.ends_at)
           then s.person_id end,
      s.provider, s.provider_confirmed, s.break_minutes, s.note, true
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
