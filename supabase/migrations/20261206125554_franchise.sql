-- Onside Hub v2 — franchise analysis and management service fees (MSF)
--
-- Rules carried over from v1:
-- * Each franchise (franchisee business) runs one or more settings (schools/clubs).
-- * Monthly sales per setting come from two exports pasted from the booking
--   website: the orders table (sales = the displayed order totals, which already
--   reflect refunds) and the transactions ledger (refunds, kept as evidence only —
--   never deducted again).
-- * MSF = sales × the franchise's rate for that month, rounded to the penny, per
--   setting. Exempt settings pay no fee. Settings can have a start/end date (e.g. a
--   handover) and individual entries can be excluded with a reason.
--   What v1 hard-coded for particular schools is now data anyone with access can see.
-- * Only the owner and members given finance access can see any of it.

-- ---------------------------------------------------------------------------
-- Finance access
-- ---------------------------------------------------------------------------
-- memberships.can_finance is defined in the foundation migration.
create or replace function app.is_finance(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid()
      and (m.role = 'owner' or m.can_finance)
      and app.mfa_verified());
$$;
grant execute on function app.is_finance(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Directory
-- ---------------------------------------------------------------------------
create table public.franchises (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 100),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, id)
);
create unique index franchises_name_idx on public.franchises (org_id, lower(name));

-- Rate history: the rate in force for a month is the latest one starting on or before it.
create table public.franchise_rates (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  franchise_id  uuid not null,
  from_month    date not null check (extract(day from from_month) = 1),
  rate_percent  numeric(5, 2) not null check (rate_percent between 0 and 100),
  created_by    uuid references auth.users (id),
  created_at    timestamptz not null default now(),
  unique (franchise_id, from_month),
  foreign key (org_id, franchise_id) references public.franchises (org_id, id) on delete cascade
);

create table public.franchise_settings (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  franchise_id  uuid not null,
  name          text not null check (char_length(name) between 2 and 100),
  starts_on     date,            -- orders before this date are not this franchise's (e.g. before a handover)
  ends_on       date,
  msf_exempt    boolean not null default false,
  exempt_reason text check (char_length(exempt_reason) <= 300),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (not msf_exempt or char_length(coalesce(exempt_reason, '')) >= 3),
  foreign key (org_id, franchise_id) references public.franchises (org_id, id)
);
create unique index franchise_settings_name_idx on public.franchise_settings (org_id, lower(name));

-- ---------------------------------------------------------------------------
-- Monthly sales
-- ---------------------------------------------------------------------------
create table public.sales_months (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  setting_id      uuid not null,
  month           date not null check (extract(day from month) = 1),
  orders_source   text not null check (octet_length(orders_source) <= 2000000),
  ledger_source   text not null check (octet_length(ledger_source) <= 2000000),
  imported_by     uuid references auth.users (id),
  imported_at     timestamptz not null default now(),
  unique (setting_id, month),
  unique (org_id, id),
  foreign key (org_id, setting_id) references public.franchise_settings (org_id, id)
);

create type public.sales_line_kind as enum ('order', 'refund');

create table public.sales_lines (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  sales_month_id   uuid not null,
  kind             public.sales_line_kind not null,
  entry_id         bigint,          -- ledger entry number (refunds)
  order_no         bigint not null,
  reference        text not null default '' check (char_length(reference) <= 100),
  customer         text not null check (char_length(customer) <= 200),
  payment_method   text not null check (char_length(payment_method) <= 40),
  occurred_on      date not null,
  amount_pence     bigint not null check (abs(amount_pence) <= 1000000000),
  excluded         boolean not null default false,
  excluded_reason  text check (char_length(excluded_reason) <= 300),
  excluded_by      uuid references auth.users (id),
  excluded_at      timestamptz,
  foreign key (org_id, sales_month_id) references public.sales_months (org_id, id) on delete cascade
);
create index sales_lines_month_idx on public.sales_lines (sales_month_id, kind);

-- ---------------------------------------------------------------------------
-- Statements: one row per setting per imported month
-- ---------------------------------------------------------------------------
create view public.msf_lines with (security_invoker = true) as
with lines as (
  select l.*, m.setting_id, m.month,
         -- inside the setting's active dates and not excluded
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
  rate.rate_percent,
  coalesce(sum(l.amount_pence) filter (where l.kind = 'order' and l.counts), 0)::bigint as sales_pence,
  count(*) filter (where l.kind = 'order' and l.counts)::integer as order_count,
  coalesce(sum(l.amount_pence) filter (where l.kind = 'refund' and l.counts), 0)::bigint as refund_pence,
  count(*) filter (where l.kind = 'refund' and l.counts)::integer as refund_count,
  count(*) filter (where not l.counts)::integer as excluded_count,
  max(l.occurred_on) as through,
  case
    when s.msf_exempt then 0
    when rate.rate_percent is null then null
    else round(coalesce(sum(l.amount_pence) filter (where l.kind = 'order' and l.counts), 0) * rate.rate_percent / 100)
  end::bigint as fee_pence
from public.sales_months m
join public.franchise_settings s on s.id = m.setting_id
join public.franchises f on f.id = s.franchise_id
left join lateral (
  select r.rate_percent from public.franchise_rates r
  where r.franchise_id = f.id and r.from_month <= m.month
  order by r.from_month desc limit 1
) rate on true
left join lines l on l.sales_month_id = m.id
group by m.id, s.id, f.id, rate.rate_percent;
grant select on public.msf_lines to authenticated;

-- ---------------------------------------------------------------------------
-- Import and exclusions (finance only)
-- ---------------------------------------------------------------------------

/**
 * Saves a setting's month from the parsed exports, replacing any earlier import
 * in one step. The app parses and checks the exports against their own totals;
 * this re-checks the shape of every line.
 */
create or replace function public.import_sales_month(
  p_setting uuid, p_month date, p_lines jsonb, p_orders_source text, p_ledger_source text, p_replace boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
  v_line jsonb;
begin
  select org_id into v_org from public.franchise_settings where id = p_setting;
  if v_org is null or not app.is_finance(v_org) then
    raise exception 'Only the owner or finance team can import sales' using errcode = '42501';
  end if;
  if extract(day from p_month) <> 1 then raise exception 'Choose a month'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 5000 then
    raise exception 'Include between 1 and 5,000 lines';
  end if;

  select id into v_id from public.sales_months where setting_id = p_setting and month = p_month for update;
  if v_id is not null and not p_replace then
    raise exception 'This month has already been imported. Tick “replace” to import it again';
  end if;
  if v_id is not null then delete from public.sales_months where id = v_id; end if;

  insert into public.sales_months (org_id, setting_id, month, orders_source, ledger_source, imported_by)
  values (v_org, p_setting, p_month, p_orders_source, p_ledger_source, auth.uid())
  returning id into v_id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if (v_line ->> 'occurred_on')::date < p_month or (v_line ->> 'occurred_on')::date >= p_month + interval '1 month' then
      raise exception 'A line is dated outside the month';
    end if;
    insert into public.sales_lines (org_id, sales_month_id, kind, entry_id, order_no, reference, customer,
                                    payment_method, occurred_on, amount_pence)
    values (v_org, v_id, (v_line ->> 'kind')::public.sales_line_kind, (v_line ->> 'entry_id')::bigint,
            (v_line ->> 'order_no')::bigint, coalesce(v_line ->> 'reference', ''), v_line ->> 'customer',
            v_line ->> 'payment_method', (v_line ->> 'occurred_on')::date, (v_line ->> 'amount_pence')::bigint);
  end loop;
  return v_id;
end;
$$;

create or replace function public.set_sales_line_excluded(p_line uuid, p_excluded boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_org uuid;
begin
  select org_id into v_org from public.sales_lines where id = p_line;
  if v_org is null or not app.is_finance(v_org) then
    raise exception 'Only the owner or finance team can change this' using errcode = '42501';
  end if;
  if p_excluded and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Give a reason for leaving this entry out';
  end if;
  update public.sales_lines
     set excluded = p_excluded,
         excluded_reason = case when p_excluded then left(trim(p_reason), 300) end,
         excluded_by = case when p_excluded then auth.uid() end,
         excluded_at = case when p_excluded then now() end
   where id = p_line;
end;
$$;

revoke all on function public.import_sales_month(uuid, date, jsonb, text, text, boolean),
  public.set_sales_line_excluded(uuid, boolean, text) from public, anon;
grant execute on function public.import_sales_month(uuid, date, jsonb, text, text, boolean),
  public.set_sales_line_excluded(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Rules, audit and row level security
-- ---------------------------------------------------------------------------
create or replace function app.stamp_rate()
returns trigger language plpgsql set search_path = ''
as $$ begin new.created_by := auth.uid(); new.created_at := now(); return new; end; $$;
create trigger franchise_rates_stamp before insert on public.franchise_rates
  for each row execute function app.stamp_rate();

create trigger franchises_audit after insert or update or delete on public.franchises for each row execute function audit.record();
create trigger franchise_rates_audit after insert or update or delete on public.franchise_rates for each row execute function audit.record();
create trigger franchise_settings_audit after insert or update or delete on public.franchise_settings for each row execute function audit.record();
create trigger sales_months_audit after insert or delete on public.sales_months for each row execute function audit.record();
create trigger sales_lines_audit after update on public.sales_lines for each row execute function audit.record();

alter table public.franchises enable row level security;
alter table public.franchise_rates enable row level security;
alter table public.franchise_settings enable row level security;
alter table public.sales_months enable row level security;
alter table public.sales_lines enable row level security;

create policy franchises_finance on public.franchises for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy franchise_rates_finance on public.franchise_rates for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy franchise_settings_finance on public.franchise_settings for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy sales_months_read on public.sales_months for select to authenticated using (app.is_finance(org_id));
create policy sales_lines_read on public.sales_lines for select to authenticated using (app.is_finance(org_id));
-- Sales are only written through import_sales_month() and set_sales_line_excluded().
revoke insert, update, delete on public.sales_months, public.sales_lines from authenticated, anon;
-- History stays: franchises and settings are switched off, not deleted.
revoke delete on public.franchises, public.franchise_settings from authenticated, anon;
