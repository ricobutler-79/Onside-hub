-- Onside Hub v2 — profit share weekly sales: the days a week actually traded
--
-- A week's sales can carry the weekdays the club traded (1 = Monday … 5 = Friday), read from the
-- pasted weekly report or ticked by finance. When set, they replace "days open" for sharing the
-- week between months: w/b 31 Aug 2026 traded Wednesday to Friday, so all of it is September's.

alter table public.profit_week_sales
  add column traded_days smallint[]
  check (traded_days is null or (cardinality(traded_days) between 1 and 5 and traded_days <@ array[1, 2, 3, 4, 5]::smallint[]));

drop function public.profit_week_plan(uuid, int);
drop function app.profit_week_parts(uuid, date);
drop function app.profit_week_split(uuid, date);

create function app.profit_week_split(p_org uuid, p_week_start date, p_days smallint[] default null)
returns table (month date, part_from date, part_to date, weight int, week_weight int, part_no int, parts int)
language sql stable security definer set search_path = ''
as $$
  with days as (
    select g.d::date as d, date_trunc('month', g.d)::date as month,
      case when p_days is not null then extract(isodow from g.d)::smallint = any (p_days)
           else not exists (select 1 from public.bank_holidays b where b.org_id = p_org and b.day = g.d::date)
            and not exists (select 1 from public.leave_closures c
                            where c.org_id = p_org and g.d::date between c.starts_on and c.ends_on) end as open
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

create function app.profit_week_parts(p_site uuid, p_week_start date)
returns table (month date, part_from date, part_to date, weight int, week_weight int, is_split boolean,
               week_no int, week_pence bigint, part_pence bigint, overridden boolean, description text, traded_days smallint[])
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
              else ' · part week, ' || sp.weight || ' of ' || sp.week_weight || ' days' end,
    ws.traded_days
  from public.sites s
  left join public.profit_week_sales ws on ws.site_id = s.id and ws.week_start = p_week_start
  cross join lateral app.profit_week_split(s.org_id, p_week_start, ws.traded_days) sp
  cross join lateral (
    select coalesce(ws.first_part_pence,
      round(ws.amount_pence::numeric * (case when sp.part_no = 1 then sp.weight else sp.week_weight - sp.weight end)
            / sp.week_weight)::bigint) as first_pence
  ) f
  where s.id = p_site;
$$;

create function public.profit_week_plan(p_site uuid, p_year int)
returns table (week_start date, week_no int, month date, part_from date, part_to date, weight int, week_weight int,
               is_split boolean, week_pence bigint, part_pence bigint, overridden boolean,
               month_status public.profit_month_status, traded_days smallint[])
language sql stable security definer set search_path = ''
as $$
  select w.d::date, p.week_no, p.month, p.part_from, p.part_to, p.weight, p.week_weight,
    p.is_split, p.week_pence, p.part_pence, p.overridden, m.status, p.traded_days
  from public.sites s
  cross join generate_series(public.profit_year_start(p_year)::timestamp, make_date(p_year + 1, 8, 31)::timestamp, interval '7 days') w(d)
  cross join lateral app.profit_week_parts(s.id, w.d::date) p
  left join public.profit_months m on m.site_id = s.id and m.month = p.month
  where s.id = p_site and app.is_finance(s.org_id) and p_year between 2000 and 2100
    and p.month between make_date(p_year, 9, 1) and make_date(p_year + 1, 8, 1)
  order by p.month, w.d;
$$;

/**
 * As before, and a row may also carry "traded_days": [3, 4, 5] (the weekdays the club traded that
 * week) or "traded_days": null to go back to the days the club is open.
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
  v_days smallint[];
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
      if v_row ? 'traded_days' and jsonb_typeof(v_row -> 'traded_days') = 'array' then
        select array_agg(distinct d::smallint order by d::smallint) into v_days
        from jsonb_array_elements_text(v_row -> 'traded_days') d;
        if v_days is null or not (v_days <@ array[1, 2, 3, 4, 5]::smallint[]) then
          raise exception 'Days traded must be Monday to Friday';
        end if;
      elsif v_row ? 'traded_days' then
        v_days := null;
      else
        v_days := v_old.traded_days;
      end if;
      select coalesce(max(sp.parts), 1) > 1 into v_split from app.profit_week_split(v_org, v_week, v_days) sp;
      -- finance's own split: as given; otherwise kept only while the week's total is unchanged
      v_first := case when not v_split then null
                      when v_row ? 'first_part_pence' then (v_row ->> 'first_part_pence')::bigint
                      when v_old.amount_pence = v_amount then v_old.first_part_pence end;
      if v_first is not null and (v_amount < 0 or v_first < 0 or v_first > v_amount) then
        raise exception 'The part for the earlier month must be between £0 and the week''s total';
      end if;
      continue when v_old.id is not null and v_old.amount_pence = v_amount
        and v_old.first_part_pence is not distinct from v_first and v_old.traded_days is not distinct from v_days;
      insert into public.profit_week_sales (org_id, site_id, week_start, amount_pence, first_part_pence, traded_days, updated_by)
      values (v_org, p_site, v_week, v_amount, v_first, v_days, auth.uid())
      on conflict (site_id, week_start) do update
        set amount_pence = excluded.amount_pence, first_part_pence = excluded.first_part_pence,
            traded_days = excluded.traded_days, updated_by = auth.uid(), updated_at = now();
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

revoke all on function app.profit_week_split(uuid, date, smallint[]), app.profit_week_parts(uuid, date) from public, anon, authenticated;
revoke all on function public.profit_week_plan(uuid, int) from public, anon;
grant execute on function public.profit_week_plan(uuid, int) to authenticated;
