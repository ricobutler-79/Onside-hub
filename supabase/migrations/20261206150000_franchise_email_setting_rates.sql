-- Franchise contact email, and an optional MSF rate per setting.
--
-- * Each franchise can have a contact email (for sending statements).
-- * A setting normally pays its franchise's rate. Finance can give a setting its own
--   rate from a chosen month; a later row with no rate puts it back on the franchise
--   rate. Like franchise rates, the history is kept, so past statements never change.

alter table public.franchises
  add column contact_email text
  check (contact_email is null
         or (char_length(contact_email) <= 254 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));

create table public.setting_rates (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  setting_id    uuid not null,
  from_month    date not null check (extract(day from from_month) = 1),
  rate_percent  numeric(5, 2) check (rate_percent between 0 and 100),   -- null = use the franchise rate again
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  unique (setting_id, from_month),
  foreign key (org_id, setting_id) references public.franchise_settings (org_id, id) on delete cascade
);

create trigger setting_rates_stamp before insert on public.setting_rates
  for each row execute function app.stamp_rate();
create trigger setting_rates_audit after insert or update or delete on public.setting_rates
  for each row execute function audit.record();

alter table public.setting_rates enable row level security;
create policy setting_rates_finance on public.setting_rates for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));

-- Same view as before; the rate is now the setting's own rate for the month if it has
-- one, otherwise the franchise's. rate_source (added at the end) says which.
create or replace view public.msf_lines with (security_invoker = true) as
with lines as (
  select l.*, m.setting_id, m.month,
         (not l.excluded
          and (s.starts_on is null or l.occurred_on >= s.starts_on)
          and (s.ends_on is null or l.occurred_on <= s.ends_on)) as counts
  from public.sales_lines l
  join public.sales_months m on m.id = l.sales_month_id
  join public.franchise_settings s on s.id = m.setting_id
)
select
  m.id as sales_month_id, m.org_id, m.month, m.imported_at,
  s.id as setting_id, s.name as setting_name, s.msf_exempt, s.exempt_reason,
  f.id as franchise_id, f.name as franchise_name,
  coalesce(own.rate_percent, rate.rate_percent) as rate_percent,
  coalesce(sum(l.amount_pence) filter (where l.kind = 'order' and l.counts), 0)::bigint as sales_pence,
  count(*) filter (where l.kind = 'order' and l.counts)::integer as order_count,
  coalesce(sum(l.amount_pence) filter (where l.kind = 'refund' and l.counts), 0)::bigint as refund_pence,
  count(*) filter (where l.kind = 'refund' and l.counts)::integer as refund_count,
  count(*) filter (where not l.counts)::integer as excluded_count,
  max(l.occurred_on) as through,
  case
    when s.msf_exempt then 0
    when coalesce(own.rate_percent, rate.rate_percent) is null then null
    else round(coalesce(sum(l.amount_pence) filter (where l.kind = 'order' and l.counts), 0)
               * coalesce(own.rate_percent, rate.rate_percent) / 100)
  end::bigint as fee_pence,
  case when own.rate_percent is not null then 'setting' else 'franchise' end as rate_source
from public.sales_months m
join public.franchise_settings s on s.id = m.setting_id
join public.franchises f on f.id = s.franchise_id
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
group by m.id, s.id, f.id, rate.rate_percent, own.rate_percent;
grant select on public.msf_lines to authenticated;
