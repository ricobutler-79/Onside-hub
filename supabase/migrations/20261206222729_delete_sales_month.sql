-- Finance can remove an imported month (e.g. an early test import or one made from
-- the wrong export). Its lines go with it; the removal is audited (sales_months_audit).
-- The only way to delete: tables keep their write grants revoked.
create or replace function public.delete_sales_month(p_sales_month uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_org uuid;
begin
  select org_id into v_org from public.sales_months where id = p_sales_month;
  if v_org is null or not app.is_finance(v_org) then
    raise exception 'Only the owner or finance team can remove an import' using errcode = '42501';
  end if;
  delete from public.sales_months where id = p_sales_month;
end;
$$;
revoke all on function public.delete_sales_month(uuid) from public, anon;
grant execute on function public.delete_sales_month(uuid) to authenticated;
