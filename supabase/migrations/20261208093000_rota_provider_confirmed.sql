-- A name on a shift is either an outside provider someone has confirmed (provider_confirmed),
-- or a name still to be matched to a member of staff. Only unmatched names are listed for review.

alter table public.shifts add column if not exists provider_confirmed boolean not null default false;

create or replace view public.rota_unlinked with (security_invoker = true) as
select s.org_id, s.provider as name,
  count(*)::int as shifts,
  count(*) filter (where s.shift_date >= current_date)::int as upcoming,
  min(s.shift_date) as first_day, max(s.shift_date) as last_day,
  string_agg(distinct st.name, ', ' order by st.name) as sites
from public.shifts s
join public.sites st on st.id = s.site_id
where s.status = 'planned' and s.person_id is null and s.provider is not null and not s.provider_confirmed
group by s.org_id, s.provider;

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
      provider = case when p_person is null then s.provider end,
      provider_confirmed = case when p_person is null then s.provider_confirmed else false end
  where s.id = any (v_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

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
      update public.shifts s set person_id = p_person, provider = null, provider_confirmed = false where s.id = v.id;
      linked := linked + 1;
    end if;
  end loop;
end;
$$;
