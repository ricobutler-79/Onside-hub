-- Put someone on a shift even though they already have another at that time: their other
-- shift(s) at that time are left empty (needing cover), then the change is made as usual.
-- Runs as the caller (row level security and the payroll guard apply as for change_shift).
create or replace function public.move_shift(
  p_shift uuid, p_scope text, p_person uuid, p_starts time, p_ends time, p_label text, p_note text,
  out changed int, out freed int)
language plpgsql security invoker set search_path = ''
as $$
declare
  v public.shifts;
  v_ids uuid[];
begin
  freed := 0;
  if p_person is null then raise exception 'Choose who covers it'; end if;
  if p_scope is null or p_scope not in ('one', 'future') then
    raise exception 'Choose just this session, or this and all future sessions';
  end if;
  select * into v from public.shifts where id = p_shift and status = 'planned';
  if not found then raise exception 'That shift is no longer on the rota'; end if;

  -- The same sessions change_shift() will change.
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

  -- Their other shifts that overlap: leave them empty so they show as needing cover.
  update public.shifts o
  set person_id = null
  where o.org_id = v.org_id and o.person_id = p_person and o.status = 'planned'
    and not (o.id = any (v_ids)) and o.starts_at < p_ends and p_starts < o.ends_at
    and o.shift_date in (select s.shift_date from public.shifts s where s.id = any (v_ids));
  get diagnostics freed = row_count;

  changed := public.change_shift(p_shift, p_scope, false, p_person, p_starts, p_ends, p_label, p_note);
end;
$$;

revoke all on function public.move_shift(uuid, text, uuid, time, time, text, text) from public, anon;
grant execute on function public.move_shift(uuid, text, uuid, time, time, text, text) to authenticated;
