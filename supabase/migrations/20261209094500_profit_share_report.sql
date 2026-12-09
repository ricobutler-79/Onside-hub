-- Profit share report: the figures behind the charts a school shares with its governors.
--
-- Built only from published statements that are current (not superseded) and not withdrawn, so
-- it can never show working figures. Both views run with the caller's rights: finance sees the
-- same rows a school contact does, and a school contact sees only their own site (the
-- profit_statements policy). Year-to-date totals are worked out here, never in the app.
-- The year runs September to August, as it does for weekly sales.

create view public.profit_share_report with (security_invoker = true) as
with live as (
  select
    s.id as statement_id, s.org_id, s.site_id, s.month, s.published_at,
    s.snapshot->>'site' as site,
    s.snapshot->>'club' as club,
    (s.snapshot->'terms'->>'school_share_bps')::int as school_share_bps,
    (extract(year from s.month)::int - case when extract(month from s.month) >= 9 then 0 else 1 end) as year_start,
    (s.snapshot->'totals'->>'income_pence')::bigint as income_pence,
    (s.snapshot->'totals'->>'cost_pence')::bigint as cost_pence,
    (s.snapshot->'totals'->>'profit_pence')::bigint as profit_pence,
    s.school_share_pence,
    (s.snapshot->'totals'->>'onside_pence')::bigint as onside_pence
  from public.profit_statements s
  where s.superseded_at is null and s.withdrawn_at is null
)
select
  l.*,
  sum(l.income_pence) over y as income_to_date_pence,
  sum(l.cost_pence) over y as cost_to_date_pence,
  sum(l.profit_pence) over y as profit_to_date_pence,
  sum(l.school_share_pence) over y as school_share_to_date_pence,
  sum(l.onside_pence) over y as onside_to_date_pence
from live l
window y as (partition by l.site_id, l.year_start order by l.month);

-- Costs by category for the year so far, from the same statements.
create view public.profit_share_report_costs with (security_invoker = true) as
select
  s.org_id, s.site_id,
  (extract(year from s.month)::int - case when extract(month from s.month) >= 9 then 0 else 1 end) as year_start,
  c->>'category' as category,
  sum((c->>'amount_pence')::bigint) as cost_pence
from public.profit_statements s
cross join lateral jsonb_array_elements(s.snapshot->'costs') c
where s.superseded_at is null and s.withdrawn_at is null
group by 1, 2, 3, 4;

revoke all on public.profit_share_report, public.profit_share_report_costs from public, anon;
grant select on public.profit_share_report, public.profit_share_report_costs to authenticated;
