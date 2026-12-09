-- A school can be shown unpublished months for review, when Onside turns that on for the site.
--
-- The owner's decision (December 2026): draft months may be shared with the school's contacts so
-- they can review them before they are confirmed. It is a switch on the site's agreement, off by
-- default. Nothing about the tables' row level security changes: a school contact still cannot read
-- profit_months, profit_lines or the agreement. They reach drafts only through the functions below,
-- which return what the statement would say (category totals or items, as the agreement sets),
-- and every screen that shows one marks it as a draft that is not confirmed.
alter table public.profit_agreements add column share_drafts boolean not null default false;

create or replace function app.school_sees_drafts(p_site uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select app.is_school_contact(p_site)
     and exists (select 1 from public.profit_agreements a where a.site_id = p_site and a.share_drafts);
$$;
revoke all on function app.school_sees_drafts(uuid) from public, anon, authenticated;

-- What a month's statement would say now: finance, or the school when drafts are shared.
create or replace function public.profit_statement_preview(p_month uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_site uuid;
  v_status public.profit_month_status;
begin
  select org_id, site_id, status into v_org, v_site, v_status from public.profit_months where id = p_month;
  if v_org is null then raise exception 'Month not found' using errcode = '42501'; end if;
  if not app.is_finance(v_org) then
    -- the school sees a draft only while it is unpublished and has some income entered
    if not app.school_sees_drafts(v_site) or v_status = 'published'
       or not exists (select 1 from public.profit_lines l where l.month_id = p_month and l.kind = 'income' and l.amount_pence <> 0) then
      raise exception 'Month not found' using errcode = '42501';
    end if;
  end if;
  return app.profit_month_snapshot(p_month);
end;
$$;

-- The drafts a school contact may review, across their sites. Empty unless sharing is on.
create or replace function public.school_review_months()
returns table (month_id uuid, site_id uuid, site text, month date, school_share_pence bigint)
language sql stable security definer set search_path = ''
as $$
  select r.month_id, r.site_id, r.snapshot->>'site', r.month, r.school_share_pence
  from public.school_contacts c
  cross join lateral app.profit_report_source(c.site_id) r
  where c.user_id = auth.uid() and r.is_preview and app.school_sees_drafts(c.site_id)
  order by r.month desc;
$$;
revoke all on function public.school_review_months() from public, anon;
grant execute on function public.school_review_months() to authenticated;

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
  if v_org is null or not (app.is_finance(v_org) or app.school_sees_drafts(p_site)) then
    raise exception 'Site not found' using errcode = '42501';
  end if;
  return query
  select (extract(year from r.month)::int - case when extract(month from r.month) >= 9 then 0 else 1 end),
    c->>'category', sum((c->>'amount_pence')::bigint)::bigint
  from app.profit_report_source(p_site) r
  cross join lateral jsonb_array_elements(r.snapshot->'costs') c
  group by 1, 2;
end;
$$;

create or replace function public.governors_attendance_preview(p_site uuid, p_year int)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.sites s where s.id = p_site;
  if v_org is null or not (app.is_finance(v_org) or app.school_sees_drafts(p_site)) then
    raise exception 'Site not found' using errcode = '42501';
  end if;
  return app.attendance_report(p_site, p_year, true);
end;
$$;
