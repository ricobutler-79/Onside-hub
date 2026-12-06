-- Onside Hub v2 — profit share: weekly sales, standing costs and copying costs forward
--
-- Weekly sales
--   Finance paste one sales figure per week (profit_week_sales, keyed by the Monday). The year runs
--   1 September to 31 August; week 1 starts on the Monday on or before 1 September. A week that
--   crosses two months is split by the days the club is open in each month (Monday to Friday, less
--   bank holidays and shutdown periods), or by an amount finance set themselves. Each part becomes
--   an income line in that month (profit_lines.week_start), so totals, statements and publishing
--   work as before. Lines are only ever written to draft months.
--
-- Standing costs (profit_standing_costs), added to every draft month from a given month:
--   fixed                a set amount each month (e.g. utilities)
--   percent_of_staffing  a percentage of the month's Staffing cost lines (employer NI, employer pension)
--   percent_of_profit    a percentage of profit after every other cost (corporation tax allowance)
--   They are worked out here and kept as cost lines (profit_lines.standing_id), refreshed whenever
--   the month's own lines change.
--
-- copy_costs_to_next_month() copies a month's hand-entered cost lines into the next month.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profit_week_sales (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  site_id           uuid not null,
  week_start        date not null check (extract(isodow from week_start) = 1),
  amount_pence      bigint not null check (abs(amount_pence) <= 100000000000),
  first_part_pence  bigint,          -- set by finance: the part of a split week that belongs to the earlier month
  updated_by        uuid references auth.users (id),
  updated_at        timestamptz not null default now(),
  unique (site_id, week_start),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade
);

create table public.profit_standing_costs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  site_id       uuid not null,
  label         text not null check (char_length(label) between 1 and 80 and label !~ '[[:cntrl:]]'),
  category      text not null check (char_length(category) between 1 and 80 and category !~ '[[:cntrl:]]'),
  basis         text not null check (basis in ('fixed', 'percent_of_staffing', 'percent_of_profit')),
  amount_pence  bigint check (amount_pence between 0 and 100000000000),
  rate_bps      int check (rate_bps between 0 and 10000),
  from_month    date not null check (extract(day from from_month) = 1),
  created_by    uuid references auth.users (id) default auth.uid(),
  created_at    timestamptz not null default now(),
  check ((basis = 'fixed') = (amount_pence is not null)),
  check ((basis <> 'fixed') = (rate_bps is not null)),
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade
);
create index profit_standing_costs_site_idx on public.profit_standing_costs (site_id, from_month);

-- Lines made by the hub. No foreign key on standing_id: a line in a published month is a record
-- and stays as it was even if the standing cost is later removed.
alter table public.profit_lines
  add column week_start   date check (week_start is null or extract(isodow from week_start) = 1),
  add column standing_id  uuid,
  add check (week_start is null or standing_id is null);
create unique index profit_lines_week_idx on public.profit_lines (month_id, week_start) where week_start is not null;
create unique index profit_lines_standing_idx on public.profit_lines (month_id, standing_id) where standing_id is not null;

alter table public.profit_week_sales enable row level security;
alter table public.profit_standing_costs enable row level security;
create policy profit_week_sales_finance on public.profit_week_sales for select to authenticated
  using (app.is_finance(org_id));
-- weekly sales are written only by save_week_sales()
revoke insert, update, delete on public.profit_week_sales from authenticated, anon;
create policy profit_standing_costs_finance on public.profit_standing_costs for all to authenticated
  using (app.is_finance(org_id)) with check (app.is_finance(org_id));

create trigger profit_week_sales_audit after insert or update or delete on public.profit_week_sales
  for each row execute function audit.record();
create trigger profit_standing_costs_audit after insert or update or delete on public.profit_standing_costs
  for each row execute function audit.record();

-- ---------------------------------------------------------------------------
-- Week numbers
-- ---------------------------------------------------------------------------
-- The Monday on or before 1 September: 2026 → 31 August 2026.
create or replace function public.profit_year_start(p_year int)
returns date language sql immutable set search_path = ''
as $$ select date_trunc('week', make_date(p_year, 9, 1)::timestamp)::date; $$;

-- A week's number in the September-to-August year that the given month belongs to.
create or replace function public.profit_week_no(p_week_start date, p_month date)
returns int language sql immutable set search_path = ''
as $$
  select ((p_week_start - public.profit_year_start(
    extract(year from p_month)::int - case when extract(month from p_month) >= 9 then 0 else 1 end)) / 7 + 1)::int;
$$;

-- ---------------------------------------------------------------------------
-- Splitting a week between months
-- ---------------------------------------------------------------------------
-- The month or months a week's sales belong to, weighted by open days (Monday to Friday, less bank
-- holidays and shutdown periods; plain weekdays if the club is shut all week). Parts with no open
-- day are dropped, so a week only counts as split when both months have a day's trading.
create or replace function app.profit_week_split(p_org uuid, p_week_start date)
returns table (month date, part_from date, part_to date, weight int, week_weight int, part_no int, parts int)
language sql stable security definer set search_path = ''
as $$
  with days as (
    select g.d::date as d, date_trunc('month', g.d)::date as month,
      not exists (select 1 from public.bank_holidays b where b.org_id = p_org and b.day = g.d::date)
      and not exists (select 1 from public.leave_closures c
                      where c.org_id = p_org and g.d::date between c.starts_on and c.ends_on) as open
    from generate_series(p_week_start::timestamp, (p_week_start + 4)::timestamp, interval '1 day') g(d)
  ), by_month as (
    select d.month,
      (case when (select count(*) from days x where x.open) > 0 then count(*) filter (where d.open) else count(*) end)::int as weight,
      coalesce(min(d.d) filter (where d.open), min(d.d)) as part_from,
      coalesce(max(d.d) filter (where d.open), max(d.d)) as part_to
    from days d group by d.month
  )
  select b.month, b.part_from, b.part_to, b.weight, (sum(b.weight) over ())::int,
    (row_number() over (order by b.month))::int, (count(*) over ())::int
  from by_month b where b.weight > 0;
$$;

-- A site's week as the hub allocates it: one row per month, with the amount for each part.
create or replace function app.profit_week_parts(p_site uuid, p_week_start date)
returns table (month date, part_from date, part_to date, weight int, week_weight int, is_split boolean,
               week_no int, week_pence bigint, part_pence bigint, overridden boolean, description text)
language sql stable security definer set search_path = ''
as $$
  select sp.month, sp.part_from, sp.part_to, sp.weight, sp.week_weight, sp.parts > 1,
    public.profit_week_no(p_week_start, sp.month),
    ws.amount_pence,
    case when ws.amount_pence is null then null
         when sp.parts = 1 then ws.amount_pence
         when sp.part_no = 1 then f.first_pence
         else ws.amount_pence - f.first_pence end,
    sp.parts > 1 and ws.first_part_pence is not null,
    'Week ' || public.profit_week_no(p_week_start, sp.month) || ' · '
      || case when sp.part_from = sp.part_to then to_char(sp.part_from, 'FMDD Mon')
              else to_char(sp.part_from, 'FMDD') || '–' || to_char(sp.part_to, 'FMDD Mon') end
      || case when sp.parts = 1 then ''
              when ws.first_part_pence is not null then ' · part week'
              else ' · part week, ' || sp.weight || ' of ' || sp.week_weight || ' days' end
  from public.sites s
  cross join lateral app.profit_week_split(s.org_id, p_week_start) sp
  left join public.profit_week_sales ws on ws.site_id = s.id and ws.week_start = p_week_start
  cross join lateral (
    select coalesce(ws.first_part_pence,
      round(ws.amount_pence::numeric * (case when sp.part_no = 1 then sp.weight else sp.week_weight - sp.weight end)
            / sp.week_weight)::bigint) as first_pence
  ) f
  where s.id = p_site;
$$;

/** The week plan for a site's year (1 September p_year to 31 August), with what has been entered. Finance only. */
create or replace function public.profit_week_plan(p_site uuid, p_year int)
returns table (week_start date, week_no int, month date, part_from date, part_to date, weight int, week_weight int,
               is_split boolean, week_pence bigint, part_pence bigint, overridden boolean, month_status public.profit_month_status)
language sql stable security definer set search_path = ''
as $$
  select w.d::date, p.week_no, p.month, p.part_from, p.part_to, p.weight, p.week_weight,
    p.is_split, p.week_pence, p.part_pence, p.overridden, m.status
  from public.sites s
  cross join generate_series(public.profit_year_start(p_year)::timestamp, make_date(p_year + 1, 8, 31)::timestamp, interval '7 days') w(d)
  cross join lateral app.profit_week_parts(s.id, w.d::date) p
  left join public.profit_months m on m.site_id = s.id and m.month = p.month
  where s.id = p_site and app.is_finance(s.org_id) and p_year between 2000 and 2100
    and p.month between make_date(p_year, 9, 1) and make_date(p_year + 1, 8, 1)
  order by p.month, w.d;
$$;

-- ---------------------------------------------------------------------------
-- Lines made by the hub can't be edited by hand
-- ---------------------------------------------------------------------------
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
  if current_user in ('authenticated', 'anon') then
    if (tg_op <> 'DELETE' and new.week_start is not null) or (tg_op <> 'INSERT' and old.week_start is not null) then
      raise exception 'Weekly sales are changed on the weekly sales page';
    end if;
    if (tg_op <> 'DELETE' and new.standing_id is not null) or (tg_op <> 'INSERT' and old.standing_id is not null) then
      raise exception 'Standing costs are changed on the site''s profit share page';
    end if;
  end if;
  update public.profit_months set updated_at = now() where id = v_month and status = 'draft';
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Standing costs → cost lines in a draft month
-- ---------------------------------------------------------------------------
create or replace function app.sync_standing_costs(p_month uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_month public.profit_months;
  v_cost public.profit_standing_costs;
  v_base bigint;
  v_amount bigint;
  v_text text;
begin
  select * into v_month from public.profit_months where id = p_month;
  if not found or v_month.status <> 'draft' then return; end if;

  delete from public.profit_lines l
   where l.month_id = p_month and l.standing_id is not null
     and not exists (select 1 from public.profit_standing_costs c
                     where c.id = l.standing_id and c.site_id = v_month.site_id and c.from_month <= v_month.month);

  for v_cost in
    select * from public.profit_standing_costs c
    where c.site_id = v_month.site_id and c.from_month <= v_month.month
    order by case c.basis when 'fixed' then 1 when 'percent_of_staffing' then 2 else 3 end, c.created_at, c.id
  loop
    if v_cost.basis = 'fixed' then
      v_amount := v_cost.amount_pence;
      v_text := v_cost.label;
    elsif v_cost.basis = 'percent_of_staffing' then
      select coalesce(sum(l.amount_pence), 0) into v_base from public.profit_lines l
       where l.month_id = p_month and l.kind = 'cost' and l.category = 'Staffing' and l.standing_id is null;
      v_amount := greatest(public.profit_school_share(v_base, v_cost.rate_bps), 0);
      v_text := v_cost.label || ' (' || trim_scale(round(v_cost.rate_bps / 100.0, 2)) || '% of staff wages)';
    else
      -- profit after every other cost, including the standing costs above
      select coalesce(sum(l.amount_pence) filter (where l.kind = 'income'), 0)
           - coalesce(sum(l.amount_pence) filter (where l.kind = 'cost'), 0) into v_base
        from public.profit_lines l
       where l.month_id = p_month
         and (l.standing_id is null or l.standing_id not in (
               select c.id from public.profit_standing_costs c where c.site_id = v_month.site_id and c.basis = 'percent_of_profit'));
      v_amount := public.profit_school_share(greatest(v_base, 0), v_cost.rate_bps);
      v_text := v_cost.label || ' (' || trim_scale(round(v_cost.rate_bps / 100.0, 2)) || '% of profit)';
    end if;

    if v_amount = 0 and v_cost.basis <> 'fixed' then
      delete from public.profit_lines where month_id = p_month and standing_id = v_cost.id;
    else
      insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence, standing_id)
      values (v_month.org_id, p_month, 'cost', v_cost.category, v_text, v_amount, v_cost.id)
      on conflict (month_id, standing_id) where standing_id is not null do update
        set category = excluded.category, description = excluded.description, amount_pence = excluded.amount_pence
        where (public.profit_lines.category, public.profit_lines.description, public.profit_lines.amount_pence)
              is distinct from (excluded.category, excluded.description, excluded.amount_pence);
    end if;
  end loop;
end;
$$;

-- Refresh when a month's own lines change, when a month is opened, and when standing costs change.
create or replace function app.profit_lines_changed()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.standing_id is null then perform app.sync_standing_costs(old.month_id); end if;
  elsif new.standing_id is null then
    perform app.sync_standing_costs(new.month_id);
  end if;
  return null;
end;
$$;
create trigger profit_lines_standing after insert or update or delete on public.profit_lines
  for each row execute function app.profit_lines_changed();

create or replace function app.profit_month_opened()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform app.sync_standing_costs(new.id);
  return null;
end;
$$;
create trigger profit_months_standing after insert on public.profit_months
  for each row execute function app.profit_month_opened();
-- reopening a month brings its standing costs up to date
create trigger profit_months_standing_reopen after update of status on public.profit_months
  for each row when (new.status = 'draft' and old.status <> 'draft') execute function app.profit_month_opened();

create or replace function app.standing_costs_changed()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform app.sync_standing_costs(m.id) from public.profit_months m
   where m.site_id = coalesce(new.site_id, old.site_id) and m.status = 'draft';
  return null;
end;
$$;
create trigger profit_standing_costs_sync after insert or update or delete on public.profit_standing_costs
  for each row execute function app.standing_costs_changed();

-- ---------------------------------------------------------------------------
-- Weekly sales → income lines in draft months
-- ---------------------------------------------------------------------------
create or replace function app.sync_profit_weeks(p_site uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  -- a month is opened as soon as a week's sales land in it
  insert into public.profit_months (org_id, site_id, month)
  select distinct ws.org_id, ws.site_id, p.month
  from public.profit_week_sales ws cross join lateral app.profit_week_parts(ws.site_id, ws.week_start) p
  where ws.site_id = p_site
  on conflict (site_id, month) do nothing;

  delete from public.profit_lines l using public.profit_months m
   where m.id = l.month_id and m.site_id = p_site and m.status = 'draft' and l.week_start is not null
     and not exists (
       select 1 from public.profit_week_sales ws cross join lateral app.profit_week_parts(ws.site_id, ws.week_start) p
       where ws.site_id = p_site and ws.week_start = l.week_start and p.month = m.month
         and p.part_pence = l.amount_pence and p.description = l.description);

  insert into public.profit_lines (org_id, month_id, kind, line_date, category, description, amount_pence, week_start)
  select ws.org_id, m.id, 'income', p.part_from, 'Income', p.description, p.part_pence, ws.week_start
  from public.profit_week_sales ws
  cross join lateral app.profit_week_parts(ws.site_id, ws.week_start) p
  join public.profit_months m on m.site_id = ws.site_id and m.month = p.month and m.status = 'draft'
  where ws.site_id = p_site
    and not exists (select 1 from public.profit_lines l where l.month_id = m.id and l.week_start = ws.week_start);
end;
$$;

/**
 * Save weekly sales for a site. p_rows is a list of
 *   { "week_start": "2026-08-31", "amount_pence": 123400 }            a week's sales
 *   { ..., "first_part_pence": 50000 }  or  "first_part_pence": null  set or clear finance's own split
 *   { "week_start": "2026-08-31", "remove": true }                    clear the week
 * Refused if it would change a month that is ready or published. Returns the number of weeks changed.
 */
create or replace function public.save_week_sales(p_site uuid, p_rows jsonb)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_row jsonb;
  v_week date;
  v_amount bigint;
  v_first bigint;
  v_old public.profit_week_sales;
  v_split boolean;
  v_locked text;
  v_count int := 0;
begin
  select org_id into v_org from public.sites where id = p_site;
  if v_org is null or not app.is_finance(v_org) then raise exception 'Site not found' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 60 then
    raise exception 'Paste between 1 and 60 weeks at a time';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_week := (v_row ->> 'week_start')::date;
    if v_week is null or extract(isodow from v_week) <> 1 then raise exception 'Each week must start on a Monday'; end if;
    select * into v_old from public.profit_week_sales where site_id = p_site and week_start = v_week;

    if coalesce((v_row ->> 'remove')::boolean, false) then
      continue when v_old.id is null;
      delete from public.profit_week_sales where id = v_old.id;
    else
      v_amount := (v_row ->> 'amount_pence')::bigint;
      if v_amount is null or abs(v_amount) > 100000000000 then
        raise exception 'Enter the sales for the week starting %', to_char(v_week, 'FMDD Mon YYYY');
      end if;
      select coalesce(max(sp.parts), 1) > 1 into v_split from app.profit_week_split(v_org, v_week) sp;
      -- finance's own split: as given; otherwise kept only while the week's total is unchanged
      v_first := case when not v_split then null
                      when v_row ? 'first_part_pence' then (v_row ->> 'first_part_pence')::bigint
                      when v_old.amount_pence = v_amount then v_old.first_part_pence end;
      if v_first is not null and (v_amount < 0 or v_first < 0 or v_first > v_amount) then
        raise exception 'The part for the earlier month must be between £0 and the week''s total';
      end if;
      continue when v_old.id is not null and v_old.amount_pence = v_amount and v_old.first_part_pence is not distinct from v_first;
      insert into public.profit_week_sales (org_id, site_id, week_start, amount_pence, first_part_pence, updated_by)
      values (v_org, p_site, v_week, v_amount, v_first, auth.uid())
      on conflict (site_id, week_start) do update
        set amount_pence = excluded.amount_pence, first_part_pence = excluded.first_part_pence,
            updated_by = auth.uid(), updated_at = now();
    end if;
    v_count := v_count + 1;

    -- a month that is ready or published keeps the income it was checked with
    select to_char(m.month, 'FMMonth YYYY') into v_locked
    from public.profit_months m
    left join lateral (select p.part_pence from app.profit_week_parts(p_site, v_week) p where p.month = m.month) np on true
    left join public.profit_lines l on l.month_id = m.id and l.week_start = v_week
    where m.site_id = p_site and m.status <> 'draft'
      and (np.part_pence is not null or l.id is not null)
      and np.part_pence is distinct from l.amount_pence
    limit 1;
    if v_locked is not null then
      raise exception '% is ready or published. Reopen it to change the week starting %', v_locked, to_char(v_week, 'FMDD Mon YYYY');
    end if;
  end loop;

  perform app.sync_profit_weeks(p_site);
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Copy a month's own cost lines into the next month
-- ---------------------------------------------------------------------------
/** Copies hand-entered cost lines (not standing costs) into next month, opening it if needed. Runs as the caller. */
create or replace function public.copy_costs_to_next_month(p_month uuid)
returns int language plpgsql security invoker set search_path = ''
as $$
declare v_month public.profit_months; v_next public.profit_months; v_count int;
begin
  select * into v_month from public.profit_months where id = p_month;
  if not found then raise exception 'Month not found'; end if;
  insert into public.profit_months (org_id, site_id, month)
  values (v_month.org_id, v_month.site_id, (v_month.month + interval '1 month')::date)
  on conflict (site_id, month) do nothing;
  select * into v_next from public.profit_months
   where site_id = v_month.site_id and month = (v_month.month + interval '1 month')::date;
  if v_next.status <> 'draft' then
    raise exception '% is ready or published. Reopen it to add costs', to_char(v_next.month, 'FMMonth YYYY');
  end if;
  insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence, recurring)
  select v_month.org_id, v_next.id, 'cost', l.category, l.description, l.amount_pence, l.recurring
  from public.profit_lines l
  where l.month_id = p_month and l.kind = 'cost' and l.standing_id is null
    and not exists (select 1 from public.profit_lines x where x.month_id = v_next.id and x.kind = 'cost'
                    and x.standing_id is null and x.description = l.description and x.category = l.category)
  order by l.created_at;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function app.profit_week_split(uuid, date), app.profit_week_parts(uuid, date), app.sync_standing_costs(uuid),
  app.sync_profit_weeks(uuid), app.profit_lines_changed(), app.profit_month_opened(), app.standing_costs_changed()
  from public, anon, authenticated;
revoke all on function public.profit_week_plan(uuid, int), public.save_week_sales(uuid, jsonb),
  public.copy_costs_to_next_month(uuid) from public, anon;
grant execute on function public.profit_week_plan(uuid, int), public.save_week_sales(uuid, jsonb),
  public.copy_costs_to_next_month(uuid) to authenticated;
