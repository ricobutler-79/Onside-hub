-- Starting work now also needs two pieces of training (the owner's decision, 8 Dec 2026):
--   * KCSIE (Keeping Children Safe in Education), completed in the last 12 months
--   * Allergies and anaphylaxis, completed and not expired
-- as well as ID, right to work and DBS.
--
-- This applies to NEW STARTERS: HR can't approve a start without both. It does not change
-- app.is_cleared(), so staff who are already working stay cleared on their Onside ID; missing
-- or lapsed training shows on their staff passport as before. A "not required" mark on the
-- passport does not count here: these two are needed to start, with no waiver.
--
-- Training is read from the person's qualifications, matched the same way as the staff
-- passport (src/lib/compliance.ts): KCSIE by title, allergies by category or title.

create or replace function app.start_training_missing(p_person uuid)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select array_remove(array[
    case when not exists (
      select 1 from public.qualifications q
      where q.person_id = p_person
        and q.title ~* 'kcsie|keeping children safe'
        and ((q.completed_on is not null
              and q.completed_on > (current_date - interval '1 year')::date
              and q.completed_on <= current_date
              and (q.expires_on is null or q.expires_on >= current_date))
          or (q.completed_on is null and q.expires_on is not null
              and q.expires_on >= current_date and q.expires_on <= (current_date + interval '1 year')::date))
    ) then 'Training: KCSIE completed in the last 12 months' end,
    case when not exists (
      select 1 from public.qualifications q
      where q.person_id = p_person
        and (q.category ~* 'epipen|allerg|anaphyla' or q.title ~* 'allerg|anaphyla|epipen')
        and (q.no_expiry or q.expires_on >= current_date or (q.expires_on is null and q.completed_on is not null))
    ) then 'Training: Allergies and anaphylaxis, in date' end
  ], null);
$$;
revoke all on function app.start_training_missing(uuid) from public, anon, authenticated;

create or replace function public.start_blockers(p_application uuid)
returns text[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_app public.applications;
  v_blockers text[] := '{}';
  v_dbs_verified boolean;
begin
  select * into v_app from public.applications where id = p_application;
  if not found or not app.is_recruiter(v_app.org_id) then
    raise exception 'Application not found' using errcode = '42501';
  end if;

  select exists (select 1 from public.checks c
                 where c.person_id = v_app.person_id and c.type = 'dbs' and c.status = 'verified')
    into v_dbs_verified;

  select v_blockers || coalesce(array_agg('Check: ' || app.check_label(c.type) order by c.type), '{}') into v_blockers
  from public.checks c
  where c.person_id = v_app.person_id
    and app.start_check(c.type)
    and c.status <> 'verified'
    and not (c.type = 'barred_list' and v_dbs_verified);

  v_blockers := v_blockers || app.start_training_missing(v_app.person_id);

  if v_app.outcome in ('rejected', 'withdrawn') then
    v_blockers := v_blockers || format('Application is %s', v_app.outcome);
  end if;
  return v_blockers;
end;
$$;
