-- After-school club starts when PE ends.
--
-- At a school with a Curriculum PE shift, the after-school club that day starts at the moment PE
-- finishes, so there is no gap between the two. This happens in two places:
--   * a NEW after-school shift takes the PE end time as its start (before it is saved);
--   * when a PE shift is saved, or its end time / day / site / label changes, that day's after-school
--     shifts move to the PE end.
-- Editing an after-school shift's own start time by hand still sticks: the rule runs on new shifts and
-- on PE changes only.
--
-- Left alone: shifts whose pay is decided (the guard in app.guard_shift would refuse anyway), shifts
-- that are not planned, days with no PE shift, PE that finishes outside 14:30 to 16:00 (a morning-only
-- PE day is not followed by anything), and any move that would make the shift end before it starts
-- or double-book someone (that shift is simply left as it was).

create or replace function app.pe_end(p_site uuid, p_day date)
returns time language sql stable set search_path = ''
as $$
  select max(s.ends_at) from public.shifts s
  where s.site_id = p_site and s.shift_date = p_day and s.status = 'planned'
    and s.label ilike 'Curriculum PE%'
    and s.ends_at between time '14:30' and time '16:00';
$$;

-- New after-school shift: start where PE ends.
create or replace function app.asc_start_at_pe_end()
returns trigger language plpgsql set search_path = ''
as $$
declare v_end time;
begin
  if new.status = 'planned' and new.label ilike 'After-school%' then
    v_end := app.pe_end(new.site_id, new.shift_date);
    if v_end is not null and v_end < new.ends_at then new.starts_at := v_end; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists shifts_asc_start on public.shifts;
create trigger shifts_asc_start before insert on public.shifts
  for each row execute function app.asc_start_at_pe_end();

-- PE shift saved or changed: that day's after-school shifts follow it.
create or replace function app.asc_follow_pe()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_end time;
  v_shift record;
begin
  if pg_trigger_depth() > 1 or new.status <> 'planned' or new.label not ilike 'Curriculum PE%' then return null; end if;
  v_end := app.pe_end(new.site_id, new.shift_date);
  if v_end is null then return null; end if;
  for v_shift in
    select s.id from public.shifts s
    where s.site_id = new.site_id and s.shift_date = new.shift_date and s.status = 'planned'
      and s.label ilike 'After-school%' and s.starts_at <> v_end and v_end < s.ends_at
      and not exists (select 1 from public.payroll_entries e where e.shift_id = s.id)
  loop
    begin
      update public.shifts set starts_at = v_end where id = v_shift.id;
    exception when others then
      null; -- a clash or a rule on that shift: leave it as it was
    end;
  end loop;
  return null;
end;
$$;
drop trigger if exists shifts_pe_followed on public.shifts;
create trigger shifts_pe_followed after insert or update of ends_at, shift_date, site_id, label, status on public.shifts
  for each row execute function app.asc_follow_pe();
