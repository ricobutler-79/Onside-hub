-- Change or remove one shift, or that shift and every later one in the same weekly series.
--
-- A "series" is the same site, weekday, start, end, session name and person (or open) as the
-- shift chosen, on later dates, still planned and not yet dealt with by payroll.
--
-- Runs as the caller (security invoker), so row level security on shifts still decides who
-- can change the rota, and the shifts_guard trigger still stops double-booking and protects
-- shifts payroll has confirmed. Returns how many shifts were changed.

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
        and not exists (select 1 from public.payroll_entries e where e.shift_id = s.id)));

  if coalesce(p_cancel, false) then
    update public.shifts s set status = 'cancelled' where s.id = any (v_ids);
    get diagnostics v_count = row_count;
    return v_count;
  end if;

  -- Say which day clashes, rather than failing on the first one without a date.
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
  set person_id = p_person, starts_at = p_starts, ends_at = p_ends, label = btrim(p_label), note = nullif(btrim(coalesce(p_note, '')), '')
  where s.id = any (v_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.change_shift(uuid, text, boolean, uuid, time, time, text, text) from public, anon;
grant execute on function public.change_shift(uuid, text, boolean, uuid, time, time, text, text) to authenticated;
