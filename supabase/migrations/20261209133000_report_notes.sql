-- Governors' report: carry each month's note to the school, so the report can explain itself
-- (for example, that September's income includes the summer holiday clubs).
-- The note is the one already shown on the month's statement; nothing new is exposed.
drop view public.profit_share_report;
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
    (s.snapshot->'totals'->>'onside_pence')::bigint as onside_pence,
    coalesce(s.snapshot->>'school_note', '') as school_note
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
revoke all on public.profit_share_report from public, anon;
grant select on public.profit_share_report to authenticated;

drop function public.profit_share_report_preview(uuid);
create function public.profit_share_report_preview(p_site uuid)
returns table (
  statement_id uuid, site_id uuid, site text, club text, month date, year_start int, is_preview boolean,
  income_pence bigint, cost_pence bigint, profit_pence bigint, school_share_pence bigint, onside_pence bigint,
  income_to_date_pence bigint, cost_to_date_pence bigint, profit_to_date_pence bigint,
  school_share_to_date_pence bigint, onside_to_date_pence bigint,
  school_share_bps int, school_note text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.sites s where s.id = p_site;
  if v_org is null or not (app.is_finance(v_org) or app.school_sees_drafts(p_site)) then
    raise exception 'Site not found' using errcode = '42501';
  end if;
  return query
  with live as (
    select r.statement_id, r.site_id, r.snapshot->>'site' as site, r.snapshot->>'club' as club, r.month,
      (extract(year from r.month)::int - case when extract(month from r.month) >= 9 then 0 else 1 end) as year_start,
      r.is_preview,
      (r.snapshot->'totals'->>'income_pence')::bigint as income_pence,
      (r.snapshot->'totals'->>'cost_pence')::bigint as cost_pence,
      (r.snapshot->'totals'->>'profit_pence')::bigint as profit_pence,
      r.school_share_pence,
      (r.snapshot->'totals'->>'onside_pence')::bigint as onside_pence,
      (r.snapshot->'terms'->>'school_share_bps')::int as school_share_bps,
      coalesce(r.snapshot->>'school_note', '') as school_note
    from app.profit_report_source(p_site) r
  )
  select l.statement_id, l.site_id, l.site, l.club, l.month, l.year_start, l.is_preview,
    l.income_pence, l.cost_pence, l.profit_pence, l.school_share_pence, l.onside_pence,
    (sum(l.income_pence) over y)::bigint, (sum(l.cost_pence) over y)::bigint, (sum(l.profit_pence) over y)::bigint,
    (sum(l.school_share_pence) over y)::bigint, (sum(l.onside_pence) over y)::bigint,
    l.school_share_bps, l.school_note
  from live l
  window y as (partition by l.year_start order by l.month)
  order by l.month;
end;
$$;
revoke all on function public.profit_share_report_preview(uuid) from public, anon;
grant execute on function public.profit_share_report_preview(uuid) to authenticated;
