-- Daily recruitment update for HR: one email each weekday morning listing every open applicant
-- and what is outstanding. Sent by the hub's scheduled job (src/app/api/cron/recruitment-digest),
-- which signs in as the server, so the data comes from one server-only function here.
--
-- recruitment_journey() keeps its guard (recruiters and HR only); its body moves into
-- app.journey() so the digest can use the same dates and counts.

create or replace function app.journey(p_org uuid)
returns table (
  application_id uuid, outcome text, invited_at timestamptz, opened_at timestamptz, form_status text,
  form_submitted_at timestamptz, form_accepted_at timestamptz,
  files_waiting int, files_accepted int, files_returned int, kinds_sent text[], first_file_at timestamptz,
  to_sign int, signed int, cleared_at timestamptz, last_activity_at timestamptz, last_nudged_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.outcome::text,
    f.created_at,
    case when f.id is not null then u.last_sign_in_at end,
    f.status::text,
    f.submitted_at,
    case when f.status::text = 'accepted' then f.reviewed_at end,
    coalesce(d.waiting, 0), coalesce(d.accepted, 0), coalesce(d.returned, 0), coalesce(d.kinds, '{}'), d.first_at,
    coalesce(s.to_sign, 0), coalesce(s.signed, 0),
    a.start_approved_at,
    greatest(a.created_at, f.updated_at, d.last_at, s.last_at, u.last_sign_in_at),
    n.last_at
  from public.applications a
  join public.people p on p.id = a.person_id
  left join public.application_forms f on f.application_id = a.id
  left join auth.users u on u.id = p.user_id
  left join lateral (
    select count(*) filter (where x.review_status = 'waiting')::int as waiting,
           count(*) filter (where x.review_status = 'accepted')::int as accepted,
           count(*) filter (where x.review_status = 'returned')::int as returned,
           array_agg(distinct x.kind::text) filter (where x.review_status <> 'returned') as kinds,
           min(x.uploaded_at) as first_at, max(greatest(x.uploaded_at, x.reviewed_at)) as last_at
    from public.documents x where x.person_id = a.person_id and x.from_applicant
  ) d on true
  left join lateral (
    select count(*) filter (where r.status::text = 'awaiting_employee')::int as to_sign,
           count(*) filter (where r.employee_signed_at is not null)::int as signed,
           max(greatest(r.sent_at, r.employee_signed_at)) as last_at
    from public.signature_requests r where r.person_id = a.person_id and r.status::text <> 'voided'
  ) s on true
  left join lateral (
    select max(g.sent_at) as last_at from public.applicant_nudges g where g.application_id = a.id
  ) n on true
  where a.org_id = p_org and a.outcome::text in ('active', 'hired');
$$;
revoke all on function app.journey(uuid) from public, anon, authenticated;

create or replace function public.recruitment_journey(p_org uuid)
returns table (
  application_id uuid, outcome text, invited_at timestamptz, opened_at timestamptz, form_status text,
  form_submitted_at timestamptz, form_accepted_at timestamptz,
  files_waiting int, files_accepted int, files_returned int, kinds_sent text[], first_file_at timestamptz,
  to_sign int, signed int, cleared_at timestamptz, last_activity_at timestamptz, last_nudged_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select * from app.journey(p_org) where app.is_recruiter(p_org);
$$;
revoke all on function public.recruitment_journey(uuid) from public, anon;
grant execute on function public.recruitment_journey(uuid) to authenticated;

/**
 * Server-only. Every open applicant in every club, with who should be told (HR managers and
 * recruiters; the owner if a club has neither) and what is outstanding. Names, dates and counts
 * only: never the contents of a form, file, reference or check.
 */
create or replace function public.recruitment_digest()
returns table (
  org_id uuid, org_name text, org_slug text, recipients text[],
  application_id uuid, person_name text, role_title text, journey jsonb,
  refs_to_review int, refs_waiting int, refs_to_send int, checks_missing int, training_missing text[])
language sql stable security definer set search_path = ''
as $$
  select o.id, o.name, o.slug,
    coalesce(
      (select array_agg(distinct lower(u.email)) from public.memberships m join auth.users u on u.id = m.user_id
        where m.org_id = o.id and m.role in ('hr_manager', 'recruiter') and u.email is not null),
      (select array_agg(distinct lower(u.email)) from public.memberships m join auth.users u on u.id = m.user_id
        where m.org_id = o.id and m.role = 'owner' and u.email is not null),
      '{}'),
    a.id, p.first_name || ' ' || p.last_name, v.title, to_jsonb(j),
    (select count(*)::int from public.referee_requests r where r.application_id = a.id and r.status::text = 'received'),
    (select count(*)::int from public.referee_requests r where r.application_id = a.id and r.status::text = 'sent'),
    (select count(*)::int from public.referee_requests r where r.application_id = a.id and r.status::text = 'draft'),
    (select count(*)::int from public.checks c
      where c.person_id = a.person_id and c.type in ('identity', 'right_to_work', 'dbs') and c.status <> 'verified'),
    app.start_training_missing(a.person_id)
  from public.organisations o
  join public.applications a on a.org_id = o.id and a.outcome::text = 'active'
  join public.people p on p.id = a.person_id
  left join public.vacancies v on v.id = a.vacancy_id
  join lateral (select * from app.journey(o.id) x where x.application_id = a.id) j on true
  order by o.name, p.last_name, p.first_name;
$$;
revoke all on function public.recruitment_digest() from public, anon, authenticated;
grant execute on function public.recruitment_digest() to service_role;
