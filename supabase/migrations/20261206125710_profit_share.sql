-- Onside Hub v2 — school profit share and the school portal
--
-- For sites run in partnership with a school (e.g. Coten End), Onside shares an
-- agreed percentage of each month's profit with the school.
--
--   profit_agreements   one per site: income basis, VAT basis, loss rule, how costs are shown
--   profit_rates        the school's percentage (basis points) from a given month
--   profit_months       the working copy for a site and month: draft → ready → published
--   profit_lines        income and cost lines in a month (editable only while draft)
--   profit_statements   published statements: immutable snapshots, versioned
--   school_contacts     school staff who can read their site's published statements
--
-- The calculation lives here (profit_month_totals and publish_profit_month) so
-- the working screen, the statement and the school all see the same numbers:
--   profit       = income − costs
--   share base   = profit, or max(profit, 0) when the loss rule is zero_school_share
--   school share = share base × rate, half pennies rounded away from zero once
--
-- Finance access only (owner or memberships.can_finance). School contacts sign in
-- to the Onside portal with an emailed link and see published statements only.

create type public.profit_income_basis    as enum ('received', 'earned');
create type public.profit_amount_basis    as enum ('vat_included', 'vat_excluded', 'not_applicable');
create type public.profit_loss_rule       as enum ('zero_school_share', 'share_loss');
create type public.profit_cost_visibility as enum ('category', 'itemised');
create type public.profit_month_status    as enum ('draft', 'ready', 'published');

-- ---------------------------------------------------------------------------
-- Agreement and rates
-- ---------------------------------------------------------------------------
create table public.profit_agreements (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  site_id          uuid not null unique,
  starts_month     date not null check (extract(day from starts_month) = 1),
  income_basis     public.profit_income_basis not null,
  amount_basis     public.profit_amount_basis not null,
  loss_rule        public.profit_loss_rule not null,
  cost_visibility  public.profit_cost_visibility not null default 'category',
  agreement_note   text not null default '' check (char_length(agreement_note) <= 2000),
  updated_at       timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade
);

create table public.profit_rates (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  site_id           uuid not null,
  from_month        date not null check (extract(day from from_month) = 1),
  school_share_bps  int not null check (school_share_bps between 0 and 10000),  -- 2500 = 25%
  created_by        uuid references auth.users (id),
  created_at        timestamptz not null default now(),
  unique (site_id, from_month),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade
);
create trigger profit_rates_stamp before insert on public.profit_rates
  for each row execute function app.stamp_rate();

-- ---------------------------------------------------------------------------
-- Months and lines
-- ---------------------------------------------------------------------------
create table public.profit_months (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  site_id      uuid not null,
  month        date not null check (extract(day from month) = 1),
  status       public.profit_month_status not null default 'draft',
  school_note  text not null default '' check (char_length(school_note) <= 2000),
  ready_by     uuid references auth.users (id),
  ready_at     timestamptz,
  updated_at   timestamptz not null default now(),
  unique (site_id, month),
  unique (org_id, id),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade
);

create table public.profit_lines (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  month_id      uuid not null,
  kind          text not null check (kind in ('income', 'cost')),
  line_date     date,
  category      text not null check (char_length(category) between 1 and 80 and category !~ '[[:cntrl:]]'),
  description   text not null check (char_length(description) between 1 and 160 and description !~ '[[:cntrl:]]'),
  amount_pence  bigint not null check (abs(amount_pence) <= 100000000000),  -- £1bn either way
  recurring     boolean not null default false,
  created_at    timestamptz not null default now(),
  foreign key (org_id, month_id) references public.profit_months (org_id, id) on delete cascade
);
create index profit_lines_month_idx on public.profit_lines (month_id, kind, created_at);

-- Status only moves through the functions below. Nothing in a month changes unless it's a draft.
create or replace function app.guard_profit_month()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and (new.status <> 'draft' or new.ready_by is not null) then
      raise exception 'New months start as a draft';
    end if;
    if tg_op = 'UPDATE' then
      if new.status is distinct from old.status or new.ready_by is distinct from old.ready_by
         or new.ready_at is distinct from old.ready_at then
        raise exception 'Use the buttons on the month to change its status';
      end if;
      if old.status <> 'draft' then raise exception 'Reopen this month to make changes'; end if;
      if (new.site_id, new.month, new.org_id) is distinct from (old.site_id, old.month, old.org_id) then
        raise exception 'A month can''t be moved';
      end if;
    end if;
    if tg_op = 'DELETE' and (old.status <> 'draft'
       or exists (select 1 from public.profit_statements s where s.month_id = old.id)) then
      raise exception 'A month that has been published can''t be deleted';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function app.guard_profit_line()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_month uuid := coalesce(new.month_id, old.month_id);
  v_status public.profit_month_status;
begin
  if tg_op = 'UPDATE' and new.month_id <> old.month_id then raise exception 'A line can''t be moved'; end if;
  select m.status into v_status from public.profit_months m where m.id = v_month;
  if not found and tg_op = 'DELETE' then return old; end if;  -- the draft month itself is being deleted
  if v_status is distinct from 'draft' then raise exception 'Reopen this month to make changes'; end if;
  update public.profit_months set updated_at = now() where id = v_month and status = 'draft';
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger profit_lines_guard before insert or update or delete on public.profit_lines
  for each row execute function app.guard_profit_line();

-- ---------------------------------------------------------------------------
-- School contacts and published statements
-- ---------------------------------------------------------------------------
create table public.school_contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  site_id     uuid not null,
  name        text not null check (char_length(name) between 2 and 120),
  email       text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  user_id     uuid references auth.users (id),   -- set by the server once a login exists
  added_by    uuid references auth.users (id) default auth.uid(),
  created_at  timestamptz not null default now(),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade
);
create unique index school_contacts_email_idx on public.school_contacts (site_id, lower(email));

create or replace function app.guard_school_contact()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and (
       (tg_op = 'INSERT' and new.user_id is not null)
    or (tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.email is distinct from old.email
                              or new.site_id is distinct from old.site_id))) then
    raise exception 'Remove the contact and add them again to change their email';
  end if;
  return new;
end;
$$;
create trigger school_contacts_guard before insert or update on public.school_contacts
  for each row execute function app.guard_school_contact();

create or replace function app.is_school_contact(p_site uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.school_contacts c where c.site_id = p_site and c.user_id = auth.uid()); $$;
grant execute on function app.is_school_contact(uuid) to authenticated;

create table public.profit_statements (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  site_id            uuid not null,
  month_id           uuid not null,
  month              date not null,
  version            int not null check (version >= 1),
  -- { club, site, month, terms, income[], costs[], totals, school_note }
  snapshot           jsonb not null,
  school_share_pence bigint not null,
  amendment_reason   text check (char_length(amendment_reason) <= 1000),
  published_by       uuid references auth.users (id),
  published_at       timestamptz not null default now(),
  superseded_at      timestamptz,
  withdrawn_at       timestamptz,
  withdrawn_reason   text check (char_length(withdrawn_reason) <= 1000),
  withdrawn_by       uuid references auth.users (id),
  unique (month_id, version),
  foreign key (org_id, month_id) references public.profit_months (org_id, id),
  foreign key (org_id, site_id) references public.sites (org_id, id)
);

-- the month guard refers to profit_statements, so it's attached once that exists
create trigger profit_months_guard before insert or update or delete on public.profit_months
  for each row execute function app.guard_profit_month();

-- ---------------------------------------------------------------------------
-- Calculation
-- ---------------------------------------------------------------------------
-- base × bps / 10000 in whole pence, half pennies away from zero.
create or replace function public.profit_school_share(p_base bigint, p_bps int)
returns bigint language sql immutable set search_path = ''
as $$ select (sign(p_base::numeric * p_bps) * floor((abs(p_base::numeric * p_bps) + 5000) / 10000))::bigint; $$;

create view public.profit_month_totals with (security_invoker = true) as
select t.*,
  t.income_pence - t.cost_pence as profit_pence,
  case when t.loss_rule = 'share_loss' then t.income_pence - t.cost_pence
       else greatest(t.income_pence - t.cost_pence, 0) end as share_base_pence,
  public.profit_school_share(
    case when t.loss_rule = 'share_loss' then t.income_pence - t.cost_pence
         else greatest(t.income_pence - t.cost_pence, 0) end,
    coalesce(t.school_share_bps, 0)) as school_share_pence
from (
  select m.id, m.org_id, m.site_id, m.month, m.status, s.name as site_name,
    a.loss_rule, a.starts_month, rate.school_share_bps,
    coalesce(sum(l.amount_pence) filter (where l.kind = 'income'), 0)::bigint as income_pence,
    coalesce(sum(l.amount_pence) filter (where l.kind = 'cost'), 0)::bigint as cost_pence,
    count(l.id) filter (where l.kind = 'income')::int as income_lines,
    count(l.id) filter (where l.kind = 'cost')::int as cost_lines
  from public.profit_months m
  join public.sites s on s.id = m.site_id
  left join public.profit_agreements a on a.site_id = m.site_id
  left join lateral (
    select r.school_share_bps from public.profit_rates r
    where r.site_id = m.site_id and r.from_month <= m.month
    order by r.from_month desc limit 1
  ) rate on true
  left join public.profit_lines l on l.month_id = m.id
  group by m.id, s.id, a.id, rate.school_share_bps
) t;
grant select on public.profit_month_totals to authenticated;

-- What's stopping a month being marked ready. Empty when it can go.
create or replace function app.profit_month_issues(p_month uuid)
returns text[] language sql stable set search_path = ''
as $$
  select array_remove(array[
    case when t.loss_rule is null then 'Set up the agreement for this site first' end,
    case when t.school_share_bps is null then 'Add the school''s percentage for this month' end,
    case when t.starts_month > t.month then 'This month is before the agreement starts' end,
    case when t.income_lines = 0 then 'Add the month''s income (enter £0.00 for a month with none)' end
  ], null)
  from public.profit_month_totals t where t.id = p_month;
$$;

-- ---------------------------------------------------------------------------
-- Status changes (finance only)
-- ---------------------------------------------------------------------------
create or replace function public.mark_profit_ready(p_month uuid, p_confirmed boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_month public.profit_months; v_issues text[];
begin
  select * into v_month from public.profit_months where id = p_month for update;
  if not found or not app.is_finance(v_month.org_id) then raise exception 'Month not found'; end if;
  if v_month.status <> 'draft' then raise exception 'This month isn''t a draft'; end if;
  if not coalesce(p_confirmed, false) then
    raise exception 'Confirm the income and costs are complete and checked';
  end if;
  v_issues := app.profit_month_issues(p_month);
  if cardinality(v_issues) > 0 then raise exception '%', v_issues[1]; end if;
  update public.profit_months set status = 'ready', ready_by = auth.uid(), ready_at = now() where id = p_month;
end;
$$;

create or replace function public.reopen_profit_month(p_month uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_month public.profit_months;
begin
  select * into v_month from public.profit_months where id = p_month for update;
  if not found or not app.is_finance(v_month.org_id) then raise exception 'Month not found'; end if;
  if v_month.status = 'draft' then return; end if;
  -- the published statement stays with the school until a new version replaces it
  update public.profit_months set status = 'draft', ready_by = null, ready_at = null where id = p_month;
end;
$$;

create or replace function public.publish_profit_month(p_month uuid, p_reason text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_month public.profit_months;
  v_agreement public.profit_agreements;
  v_totals public.profit_month_totals;
  v_version int;
  v_costs jsonb;
  v_id uuid;
begin
  select * into v_month from public.profit_months where id = p_month for update;
  if not found or not app.is_finance(v_month.org_id) then raise exception 'Month not found'; end if;
  if v_month.status <> 'ready' then raise exception 'Mark the month as ready before publishing'; end if;
  if v_month.ready_by = auth.uid() and exists (
       select 1 from public.memberships m
       where m.org_id = v_month.org_id and m.user_id <> auth.uid() and (m.role = 'owner' or m.can_finance)) then
    raise exception 'Someone else with finance access needs to publish this month';
  end if;

  select * into v_agreement from public.profit_agreements where site_id = v_month.site_id;
  select * into v_totals from public.profit_month_totals where id = p_month;
  if cardinality(app.profit_month_issues(p_month)) > 0 then
    raise exception '%', (app.profit_month_issues(p_month))[1];
  end if;

  select coalesce(max(version), 0) + 1 into v_version from public.profit_statements where month_id = p_month;
  if v_version > 1 and char_length(coalesce(trim(p_reason), '')) < 5 then
    raise exception 'Give the school a reason for the revised statement';
  end if;

  if v_agreement.cost_visibility = 'itemised' then
    select coalesce(jsonb_agg(jsonb_build_object('date', l.line_date, 'category', l.category,
             'description', l.description, 'amount_pence', l.amount_pence) order by l.line_date nulls last, l.created_at), '[]')
      into v_costs from public.profit_lines l where l.month_id = p_month and l.kind = 'cost';
  else
    select coalesce(jsonb_agg(jsonb_build_object('category', g.category, 'description', g.category,
             'amount_pence', g.total) order by g.category), '[]')
      into v_costs
      from (select l.category, sum(l.amount_pence)::bigint as total from public.profit_lines l
            where l.month_id = p_month and l.kind = 'cost' group by l.category) g;
  end if;

  update public.profit_statements set superseded_at = now()
   where month_id = p_month and superseded_at is null;

  insert into public.profit_statements
    (org_id, site_id, month_id, month, version, snapshot, school_share_pence, amendment_reason, published_by)
  values (v_month.org_id, v_month.site_id, p_month, v_month.month, v_version,
    jsonb_build_object(
      'club', (select o.name from public.organisations o where o.id = v_month.org_id),
      'site', v_totals.site_name,
      'month', to_char(v_month.month, 'YYYY-MM'),
      'terms', jsonb_build_object(
        'school_share_bps', v_totals.school_share_bps,
        'income_basis', v_agreement.income_basis,
        'amount_basis', v_agreement.amount_basis,
        'loss_rule', v_agreement.loss_rule,
        'cost_visibility', v_agreement.cost_visibility,
        'starts_month', to_char(v_agreement.starts_month, 'YYYY-MM'),
        'agreement_note', v_agreement.agreement_note),
      'income', (select coalesce(jsonb_agg(jsonb_build_object('date', l.line_date, 'description', l.description,
                   'amount_pence', l.amount_pence) order by l.line_date nulls last, l.created_at), '[]')
                 from public.profit_lines l where l.month_id = p_month and l.kind = 'income'),
      'costs', v_costs,
      'totals', jsonb_build_object(
        'income_pence', v_totals.income_pence,
        'cost_pence', v_totals.cost_pence,
        'profit_pence', v_totals.profit_pence,
        'share_base_pence', v_totals.share_base_pence,
        'school_share_pence', v_totals.school_share_pence,
        'onside_pence', v_totals.profit_pence - v_totals.school_share_pence),
      'school_note', v_month.school_note),
    v_totals.school_share_pence,
    nullif(trim(coalesce(p_reason, '')), ''),
    auth.uid())
  returning id into v_id;

  update public.profit_months set status = 'published' where id = p_month;
  return v_id;
end;
$$;

create or replace function public.withdraw_profit_statement(p_statement uuid, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_statement public.profit_statements;
begin
  select * into v_statement from public.profit_statements where id = p_statement for update;
  if not found or not app.is_finance(v_statement.org_id) then raise exception 'Statement not found'; end if;
  if v_statement.withdrawn_at is not null then raise exception 'This statement has already been withdrawn'; end if;
  if char_length(coalesce(trim(p_reason), '')) < 5 then raise exception 'Say why the statement is being withdrawn'; end if;
  update public.profit_statements
     set withdrawn_at = now(), withdrawn_reason = trim(p_reason), withdrawn_by = auth.uid()
   where id = p_statement;
  -- if it was the current version, the month goes back to draft to be put right
  if v_statement.superseded_at is null then
    update public.profit_months set status = 'draft', ready_by = null, ready_at = null where id = v_statement.month_id;
  end if;
end;
$$;

-- Copies last month's recurring costs into a draft month (runs as the caller, so RLS applies).
create or replace function public.copy_recurring_costs(p_month uuid)
returns int language plpgsql security invoker set search_path = ''
as $$
declare v_month public.profit_months; v_count int;
begin
  select * into v_month from public.profit_months where id = p_month;
  if not found then raise exception 'Month not found'; end if;
  insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence, recurring)
  select v_month.org_id, p_month, 'cost', l.category, l.description, l.amount_pence, true
  from public.profit_lines l
  join public.profit_months prev on prev.id = l.month_id
  where prev.site_id = v_month.site_id
    and prev.month = (v_month.month - interval '1 month')::date
    and l.kind = 'cost' and l.recurring
    and not exists (select 1 from public.profit_lines x where x.month_id = p_month and x.kind = 'cost'
                    and x.recurring and x.description = l.description and x.category = l.category);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Server-only: attach a school contact's login (never re-points an existing one).
create or replace function public.link_school_login(p_contact uuid, p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.school_contacts set user_id = p_user
   where id = p_contact and (user_id is null or user_id = p_user);
  if not found then raise exception 'This contact is already linked to a different sign-in'; end if;
end;
$$;

revoke all on function public.mark_profit_ready(uuid, boolean), public.reopen_profit_month(uuid),
  public.publish_profit_month(uuid, text), public.withdraw_profit_statement(uuid, text),
  public.copy_recurring_costs(uuid), public.link_school_login(uuid, uuid) from public, anon;
grant execute on function public.mark_profit_ready(uuid, boolean), public.reopen_profit_month(uuid),
  public.publish_profit_month(uuid, text), public.withdraw_profit_statement(uuid, text),
  public.copy_recurring_costs(uuid) to authenticated;
revoke execute on function public.link_school_login(uuid, uuid) from authenticated;
grant execute on function public.link_school_login(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profit_agreements enable row level security;
alter table public.profit_rates      enable row level security;
alter table public.profit_months     enable row level security;
alter table public.profit_lines      enable row level security;
alter table public.school_contacts   enable row level security;
alter table public.profit_statements enable row level security;

create policy profit_agreements_finance on public.profit_agreements for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy profit_rates_finance on public.profit_rates for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy profit_months_finance on public.profit_months for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy profit_lines_finance on public.profit_lines for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy school_contacts_finance on public.school_contacts for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));
create policy school_contacts_self on public.school_contacts for select to authenticated
  using (user_id = auth.uid());

-- Statements: finance sees everything; a school contact sees their site's, unless withdrawn.
create policy profit_statements_read on public.profit_statements for select to authenticated
  using (app.is_finance(org_id) or (withdrawn_at is null and app.is_school_contact(site_id)));
revoke insert, update, delete on public.profit_statements from authenticated, anon;
-- rates are a history: to correct one, delete it and add the right one (statements keep their own copy)
revoke update on public.profit_rates from authenticated, anon;

create trigger profit_agreements_audit after insert or update or delete on public.profit_agreements for each row execute function audit.record();
create trigger profit_rates_audit after insert or update or delete on public.profit_rates for each row execute function audit.record();
create trigger profit_months_audit after insert or update or delete on public.profit_months for each row execute function audit.record();
create trigger profit_lines_audit after insert or update or delete on public.profit_lines for each row execute function audit.record();
create trigger school_contacts_audit after insert or update or delete on public.school_contacts for each row execute function audit.record();
create trigger profit_statements_audit after insert or update on public.profit_statements for each row execute function audit.record();
