-- One place builds a statement's snapshot, so a preview and the published record can never differ.
--
-- app.profit_month_snapshot(month) is the snapshot exactly as publish_profit_month() stores it.
-- publish_profit_month() now calls it (no change to what is stored), and finance can ask for it
-- before publishing through profit_statement_preview(), to see what the school will see.
create or replace function app.profit_month_snapshot(p_month uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_month public.profit_months;
  v_agreement public.profit_agreements;
  v_totals public.profit_month_totals;
  v_costs jsonb;
begin
  select * into v_month from public.profit_months where id = p_month;
  if not found then return null; end if;
  select * into v_agreement from public.profit_agreements where site_id = v_month.site_id;
  select * into v_totals from public.profit_month_totals where id = p_month;

  if v_agreement.cost_visibility = 'itemised' then
    select coalesce(jsonb_agg(jsonb_build_object('date', l.line_date, 'category', l.category,
             'description', l.description, 'amount_pence', l.amount_pence, 'standing', l.standing_id is not null)
             order by l.standing_id is not null, l.line_date nulls last, l.created_at), '[]')
      into v_costs from public.profit_lines l where l.month_id = p_month and l.kind = 'cost';
  else
    select coalesce(jsonb_agg(jsonb_build_object('category', g.category, 'description', g.category,
             'amount_pence', g.total, 'standing', g.standing) order by g.standing, g.category), '[]')
      into v_costs
      from (select l.category, l.standing_id is not null as standing, sum(l.amount_pence)::bigint as total
            from public.profit_lines l
            where l.month_id = p_month and l.kind = 'cost' group by l.category, l.standing_id is not null) g;
  end if;


  return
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
      'school_note', v_month.school_note);
end;
$$;
revoke all on function app.profit_month_snapshot(uuid) from public, anon, authenticated;

-- Finance only: what this month's statement would say if it were published now.
create or replace function public.profit_statement_preview(p_month uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select org_id into v_org from public.profit_months where id = p_month;
  if v_org is null or not app.is_finance(v_org) then raise exception 'Month not found' using errcode = '42501'; end if;
  return app.profit_month_snapshot(p_month);
end;
$$;
revoke all on function public.profit_statement_preview(uuid) from public, anon;
grant execute on function public.profit_statement_preview(uuid) to authenticated;

create or replace function public.publish_profit_month(p_month uuid, p_reason text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_month public.profit_months;
  v_agreement public.profit_agreements;
  v_totals public.profit_month_totals;
  v_version int;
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

  update public.profit_statements set superseded_at = now()
   where month_id = p_month and superseded_at is null;

  insert into public.profit_statements
    (org_id, site_id, month_id, month, version, snapshot, school_share_pence, amendment_reason, published_by)
  values (v_month.org_id, v_month.site_id, p_month, v_month.month, v_version,
    app.profit_month_snapshot(p_month),
    v_totals.school_share_pence,
    nullif(trim(coalesce(p_reason, '')), ''),
    auth.uid())
  returning id into v_id;

  update public.profit_months set status = 'published' where id = p_month;
  return v_id;
end;
$$;
