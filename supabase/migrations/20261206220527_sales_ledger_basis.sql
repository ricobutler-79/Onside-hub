-- One-export sales import. The booking website's "monthly transactions" export is
-- enough on its own: every payment in, and every refund out, with Sum and Total lines.
--
--   sales_months.basis   'orders' (the old two-export import: order Totals already net of
--                        refunds, refunds kept only as evidence) or 'ledger' (payments in,
--                        and refunds out are taken off). Existing months stay 'orders',
--                        so their fees don't change.
--   msf_lines            sales_pence (and so fee_pence) = orders, minus refunds for 'ledger' months.
--                        order_count counts orders, not payment lines (a ledger order can have several).
--   import_sales_month() a 7-argument version takes the basis; the 6-argument one is unchanged.

alter table public.sales_months
  add column basis text not null default 'orders' check (basis in ('orders', 'ledger'));

create or replace function public.import_sales_month(
  p_setting uuid, p_month date, p_lines jsonb, p_orders_source text, p_ledger_source text, p_replace boolean,
  p_basis text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if p_basis is null or p_basis not in ('orders', 'ledger') then raise exception 'Choose how the sales were exported'; end if;
  v_id := public.import_sales_month(p_setting, p_month, p_lines, p_orders_source, p_ledger_source, p_replace);
  update public.sales_months set basis = p_basis where id = v_id;
  return v_id;
end;
$$;
revoke all on function public.import_sales_month(uuid, date, jsonb, text, text, boolean, text) from public, anon;
grant execute on function public.import_sales_month(uuid, date, jsonb, text, text, boolean, text) to authenticated;

-- Same view, same columns; sales are net of refunds for 'ledger' months. basis is added at the end.
create or replace view public.msf_lines with (security_invoker = true) as
with lines as (
  select l.*, m.setting_id, m.month,
         (not l.excluded
          and (s.starts_on is null or l.occurred_on >= s.starts_on)
          and (s.ends_on is null or l.occurred_on <= s.ends_on)) as counts
  from public.sales_lines l
  join public.sales_months m on m.id = l.sales_month_id
  join public.franchise_settings s on s.id = m.setting_id
),
totals as (
  select m.id as sales_month_id,
         coalesce(sum(l.amount_pence) filter (where l.kind = 'order' and l.counts), 0)
           - case when m.basis = 'ledger'
                  then coalesce(sum(l.amount_pence) filter (where l.kind = 'refund' and l.counts), 0)
                  else 0 end as sales_pence
  from public.sales_months m
  left join lines l on l.sales_month_id = m.id
  group by m.id
)
select
  m.id as sales_month_id, m.org_id, m.month, m.imported_at,
  s.id as setting_id, s.name as setting_name, s.msf_exempt, s.exempt_reason,
  f.id as franchise_id, f.name as franchise_name,
  coalesce(own.rate_percent, rate.rate_percent) as rate_percent,
  t.sales_pence::bigint as sales_pence,
  count(distinct l.order_no) filter (where l.kind = 'order' and l.counts)::integer as order_count,
  coalesce(sum(l.amount_pence) filter (where l.kind = 'refund' and l.counts), 0)::bigint as refund_pence,
  count(*) filter (where l.kind = 'refund' and l.counts)::integer as refund_count,
  count(*) filter (where not l.counts)::integer as excluded_count,
  max(l.occurred_on) as through,
  case
    when s.msf_exempt then 0
    when coalesce(own.rate_percent, rate.rate_percent) is null then null
    else round(t.sales_pence * coalesce(own.rate_percent, rate.rate_percent) / 100)
  end::bigint as fee_pence,
  case when own.rate_percent is not null then 'setting' else 'franchise' end as rate_source,
  m.basis
from public.sales_months m
join public.franchise_settings s on s.id = m.setting_id
join public.franchises f on f.id = s.franchise_id
join totals t on t.sales_month_id = m.id
left join lateral (
  select r.rate_percent from public.franchise_rates r
  where r.franchise_id = f.id and r.from_month <= m.month
  order by r.from_month desc limit 1
) rate on true
left join lateral (
  select r.rate_percent from public.setting_rates r
  where r.setting_id = s.id and r.from_month <= m.month
  order by r.from_month desc limit 1
) own on true
left join lines l on l.sales_month_id = m.id
group by m.id, s.id, f.id, t.sales_pence, rate.rate_percent, own.rate_percent;
grant select on public.msf_lines to authenticated;
