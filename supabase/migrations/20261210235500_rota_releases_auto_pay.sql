-- Correcting the rota after the 7pm automatic pay confirmation.
-- Before: any shift with a payroll entry was locked, so fixing tonight's rota needed payroll to
-- clear it first. Now an AUTOMATIC confirmation (made by app.auto_confirm_payroll, so with no
-- person who decided it and no reason) is released when the shift is changed, as long as the pay
-- period hasn't been handed over. The next automatic run confirms the corrected shift again.
-- Anything a person decided (confirmed by hand, excluded with a reason) stays locked as before,
-- and nothing in a handed-over period can change.

create or replace function app.release_auto_pay(p_shift uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_deleted int;
begin
  delete from public.payroll_entries e
  where e.shift_id = p_shift and e.status = 'confirmed' and e.decided_by is null and e.reason is null
    and not app.period_locked(e.org_id, e.period);
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;
revoke all on function app.release_auto_pay(uuid) from public, anon, authenticated;

create or replace function app.guard_shift()
returns trigger
language plpgsql set search_path = ''
as $$
declare v_entry boolean;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_entry := exists (select 1 from public.payroll_entries e where e.shift_id = old.id);
    if v_entry and (tg_op = 'DELETE' or
        (new.shift_date, new.starts_at, new.ends_at, new.person_id, new.break_minutes, new.status, new.site_id)
        is distinct from (old.shift_date, old.starts_at, old.ends_at, old.person_id, old.break_minutes, old.status, old.site_id)) then
      -- An automatic confirmation in an open period is released; the next run confirms the change.
      if not app.release_auto_pay(old.id) then
        raise exception 'Pay for this shift was confirmed or excluded by hand, or the month has been handed over. Clear it in payroll before changing the shift';
      end if;
    end if;
    if tg_op = 'DELETE' then return old; end if;
  end if;

  if new.person_id is not null and new.status = 'planned' then
    if not exists (select 1 from public.people p where p.id = new.person_id and p.status = 'active') then
      raise exception 'Only active staff can be put on the rota';
    end if;
    if exists (select 1 from public.shifts s
               where s.person_id = new.person_id and s.shift_date = new.shift_date and s.status = 'planned'
                 and s.id <> new.id and s.starts_at < new.ends_at and new.starts_at < s.ends_at) then
      raise exception 'That person already has a shift at that time';
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
