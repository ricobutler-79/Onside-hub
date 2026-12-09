-- Finance's preview of the governors' report, before months are published.
--
-- Same shape as profit_share_report / profit_share_report_costs, but for one site and including
-- months that are not published yet (with some income entered), taken from app.profit_month_snapshot()
-- so each month reads exactly as its statement will. Finance only; the school's own report still
-- reads published statements alone. Year-to-date totals are worked out here, as in the live report.
create or replace function app.profit_report_source(p_site uuid)
returns table (statement_id uuid, month_id uuid, org_id uuid, site_id uuid, month date, snapshot jsonb, school_share_pence bigint, is_preview boolean)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.month_id, s.org_id, s.site_id, s.month, s.snapshot, s.school_share_pence, false
  from public.profit_statements s
  where s.site_id = p_site and s.superseded_at is null and s.withdrawn_at is null
  union all
  select null::uuid, m.id, m.org_id, m.site_id, m.month, snap.j, (snap.j->'totals'->>'school_share_pence')::bigint, true
  from public.profit_months m
  cross join lateral (select app.profit_month_snapshot(m.id) as j) snap
  where m.site_id = p_site and m.status <> 'published'
    and exists (select 1 from public.profit_lines l where l.month_id = m.id and l.kind = 'income' and l.amount_pence <> 0)
    and not exists (select 1 from public.profit_statements s
                    where s.month_id = m.id and s.superseded_at is null and s.withdrawn_at is null);
$$;
revoke all on function app.profit_report_source(uuid) from public, anon, authenticated;

create or replace function public.profit_share_report_preview(p_site uuid)
returns table (
  statement_id uuid, site_id uuid, site text, club text, month date, year_start int, is_preview boolean,
  income_pence bigint, cost_pence bigint, profit_pence bigint, school_share_pence bigint, onside_pence bigint,
  income_to_date_pence bigint, cost_to_date_pence bigint, profit_to_date_pence bigint,
  school_share_to_date_pence bigint, onside_to_date_pence bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.sites s where s.id = p_site;
  if v_org is null or not app.is_finance(v_org) then raise exception 'Site not found' using errcode = '42501'; end if;
  return query
  with live as (
    select r.statement_id, r.site_id, r.snapshot->>'site' as site, r.snapshot->>'club' as club, r.month,
      (extract(year from r.month)::int - case when extract(month from r.month) >= 9 then 0 else 1 end) as year_start,
      r.is_preview,
      (r.snapshot->'totals'->>'income_pence')::bigint as income_pence,
      (r.snapshot->'totals'->>'cost_pence')::bigint as cost_pence,
      (r.snapshot->'totals'->>'profit_pence')::bigint as profit_pence,
      r.school_share_pence,
      (r.snapshot->'totals'->>'onside_pence')::bigint as onside_pence
    from app.profit_report_source(p_site) r
  )
  select l.*,
    (sum(l.income_pence) over y)::bigint, (sum(l.cost_pence) over y)::bigint, (sum(l.profit_pence) over y)::bigint,
    (sum(l.school_share_pence) over y)::bigint, (sum(l.onside_pence) over y)::bigint
  from live l
  window y as (partition by l.year_start order by l.month)
  order by l.month;
end;
$$;

create or replace function public.profit_share_report_costs_preview(p_site uuid)
returns table (year_start int, category text, cost_pence bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.sites s where s.id = p_site;
  if v_org is null or not app.is_finance(v_org) then raise exception 'Site not found' using errcode = '42501'; end if;
  return query
  select (extract(year from r.month)::int - case when extract(month from r.month) >= 9 then 0 else 1 end),
    c->>'category', sum((c->>'amount_pence')::bigint)::bigint
  from app.profit_report_source(p_site) r
  cross join lateral jsonb_array_elements(r.snapshot->'costs') c
  group by 1, 2;
end;
$$;

revoke all on function public.profit_share_report_preview(uuid), public.profit_share_report_costs_preview(uuid) from public, anon;
grant execute on function public.profit_share_report_preview(uuid), public.profit_share_report_costs_preview(uuid) to authenticated;
