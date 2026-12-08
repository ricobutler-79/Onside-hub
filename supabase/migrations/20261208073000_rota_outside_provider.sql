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

    insert into public.shifts (org_id, site_id, template_id, shift_date, starts_at, ends_at, label, person_id, provider, break_minutes, note, is_draft)
    select s.org_id, s.site_id, s.template_id, v_day, s.starts_at, s.ends_at, s.label,
      case when s.person_id is not null
            and exists (select 1 from public.people p where p.id = s.person_id and p.status = 'active')
            and not exists (select 1 from public.shifts o
                            where o.person_id = s.person_id and o.shift_date = v_day and o.status = 'planned'
                              and o.starts_at < s.ends_at and s.starts_at < o.ends_at)
           then s.person_id end,
      s.provider, s.break_minutes, s.note, true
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

-- Changing a shift: a series also matches on the provider, and putting a member of staff on
-- a shift takes the outside provider off it.
create or replace function public.change_shift(
  p_shift uuid, p_scope text, p_cancel boolean,
  p_person uuid, p_starts time, p_ends time, p_label text, p_note text)
returns int
language plpgsql security invoker set search_path = ''
as $$
declare
  v public.shifts;
  v_ids uuid[];
  v_clash date;
  v_count int;
begin
  if p_scope is null or p_scope not in ('one', 'future') then
    raise exception 'Choose just this session, or this and all future sessions';
  end if;
  select * into v from public.shifts where id = p_shift and status = 'planned';
  if not found then raise exception 'That shift is no longer on the rota'; end if;

  if not coalesce(p_cancel, false) then
    if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'The shift must end after it starts'; end if;
    if p_label is null or char_length(btrim(p_label)) not between 1 and 80 then raise exception 'Give the session a name (up to 80 characters)'; end if;
    if char_length(coalesce(p_note, '')) > 500 then raise exception 'Keep the note under 500 characters'; end if;
  end if;

  select array_agg(s.id) into v_ids
  from public.shifts s
  where s.org_id = v.org_id and s.status = 'planned'
    and (s.id = v.id
      or (p_scope = 'future'
        and s.site_id = v.site_id and s.shift_date > v.shift_date
        and extract(isodow from s.shift_date) = extract(isodow from v.shift_date)
        and s.starts_at = v.starts_at and s.ends_at = v.ends_at and s.label = v.label
        and s.person_id is not distinct from v.person_id
        and s.provider is not distinct from v.provider
        and not exists (select 1 from public.payroll_entries e where e.shift_id = s.id)));

  if coalesce(p_cancel, false) then
    update public.shifts s set status = 'cancelled' where s.id = any (v_ids);
    get diagnostics v_count = row_count;
    return v_count;
  end if;

  if p_person is not null then
    select min(s.shift_date) into v_clash
    from public.shifts s
    join public.shifts o on o.person_id = p_person and o.shift_date = s.shift_date and o.status = 'planned'
      and not (o.id = any (v_ids)) and o.starts_at < p_ends and p_starts < o.ends_at
    where s.id = any (v_ids);
    if v_clash is not null then
      raise exception 'That person already has a shift at that time on %. Nothing was changed', to_char(v_clash, 'FMDay FMDD Mon');
    end if;
  end if;

  update public.shifts s
  set person_id = p_person, starts_at = p_starts, ends_at = p_ends, label = btrim(p_label), note = nullif(btrim(coalesce(p_note, '')), ''),
      provider = case when p_person is null then s.provider end
  where s.id = any (v_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
