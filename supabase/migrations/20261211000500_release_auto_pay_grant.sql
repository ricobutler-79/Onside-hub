-- The shift guard runs as the signed-in user, so it needs to be able to call this.
-- It only ever releases an automatic confirmation in an open period, and only for someone who
-- manages the rota of that club.
create or replace function app.release_auto_pay(p_shift uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_deleted int;
begin
  delete from public.payroll_entries e
  where e.shift_id = p_shift and e.status = 'confirmed' and e.decided_by is null and e.reason is null
    and not app.period_locked(e.org_id, e.period)
    and app.is_operations(e.org_id);
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;
revoke all on function app.release_auto_pay(uuid) from public, anon;
grant execute on function app.release_auto_pay(uuid) to authenticated;
