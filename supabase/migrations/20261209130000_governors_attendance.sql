-- Attendance for the governors' report: places booked, from Pulse weekly reports.
--
-- Counts only (no names of children or staff). The school's version covers only weeks that fall in
-- a month with a current published statement, so it moves in step with what has been shared; a week
-- belongs to the month its Wednesday is in. Finance can preview every week of the year.
-- The year runs September to August, as it does everywhere in profit share.
create or replace function app.attendance_report(p_site uuid, p_year int, p_all boolean)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with weeks as (
    select r.week_start, r.rows
    from public.weekly_reports r
    where r.site_id = p_site
      and (r.week_start + 2) >= make_date(p_year, 9, 1) and (r.week_start + 2) < make_date(p_year + 1, 9, 1)
      and (p_all or exists (
            select 1 from public.profit_statements s
            where s.site_id = p_site and s.superseded_at is null and s.withdrawn_at is null
              and s.month = date_trunc('month', (r.week_start + 2)::timestamp)::date))
  ),
  cells as (
    select w.week_start, a.value->>'name' as name, d.ord::int as dow,
      coalesce((d.value->>'booked')::int, 0) as booked,
      (d.value->>'capacity')::int as capacity,
      coalesce((d.value->>'closed')::boolean, false) as closed
    from weeks w
    cross join lateral jsonb_array_elements(w.rows) a
    cross join lateral jsonb_array_elements(a.value->'days') with ordinality d(value, ord)
  )
  select jsonb_build_object(
    'week_count', (select count(*) from weeks),
    'bookings', (select coalesce(sum(booked), 0) from cells),
    'places', (select coalesce(sum(capacity), 0) from cells where capacity is not null and not closed),
    'booked_with_places', (select coalesce(sum(booked), 0) from cells where capacity is not null and not closed),
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week_start', x.week_start, 'bookings', x.bookings) order by x.week_start), '[]')
              from (select week_start, sum(booked)::int as bookings from cells group by week_start) x),
    'clubs', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'bookings', x.bookings, 'places', x.places) order by x.bookings desc, x.name), '[]')
              from (select name, sum(booked)::int as bookings,
                           coalesce(sum(capacity) filter (where capacity is not null and not closed), 0)::int as places
                    from cells group by name) x),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('dow', x.dow, 'bookings', x.bookings) order by x.dow), '[]')
             from (select dow, sum(booked)::int as bookings from cells where dow between 1 and 5 group by dow) x),
    'quietest', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'dow', x.dow, 'sessions', x.sessions,
                          'bookings', x.bookings, 'places', x.places) order by x.fill, x.name, x.dow), '[]')
                 from (select name, dow, count(*)::int as sessions, sum(booked)::int as bookings, sum(capacity)::int as places,
                              sum(booked)::numeric / sum(capacity) as fill
                       from cells where capacity > 0 and not closed and dow between 1 and 5
                       group by name, dow
                       order by fill, name, dow limit 8) x)
  );
$$;
revoke all on function app.attendance_report(uuid, int, boolean) from public, anon, authenticated;

-- The school's own figures (and finance's view of them): weeks in published months only.
create or replace function public.governors_attendance(p_site uuid, p_year int)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.sites s where s.id = p_site;
  if v_org is null or not (app.is_finance(v_org) or app.is_school_contact(p_site)) then
    raise exception 'Site not found' using errcode = '42501';
  end if;
  return app.attendance_report(p_site, p_year, false);
end;
$$;

-- Finance only: every week of the year, published month or not.
create or replace function public.governors_attendance_preview(p_site uuid, p_year int)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
begin
  select s.org_id into v_org from public.sites s where s.id = p_site;
  if v_org is null or not app.is_finance(v_org) then raise exception 'Site not found' using errcode = '42501'; end if;
  return app.attendance_report(p_site, p_year, true);
end;
$$;

revoke all on function public.governors_attendance(uuid, int), public.governors_attendance_preview(uuid, int) from public, anon;
grant execute on function public.governors_attendance(uuid, int), public.governors_attendance_preview(uuid, int) to authenticated;
