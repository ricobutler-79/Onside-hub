-- Central record: everything Ofsted and Keeping Children Safe in Education expect.
--
-- KCSIE (the single central record) asks for each check whether it was done and the
-- date; the EYFS framework (from September 2025) also asks for references, the DBS
-- certificate number, the date it was obtained and who obtained (saw) it. Safer
-- recruitment practice adds full name, address, date of birth, role and the evidence
-- seen. This adds those to the view:
--   * role, date of birth and home address (person_details is HR only, and so is this view)
--   * for each check: the evidence seen (checks.method) and who verified it
--   * prohibition from teaching (new check type), references, overseas and
--     qualification dates, Childcare Act disqualification date
-- Who verified a check is shown as their sign-in email, via app.checker_email(),
-- which only answers HR managers and owners of the club the check belongs to.

-- New check type: every existing person gets a row, like app.create_checks() does for new people.
insert into public.checks (org_id, person_id, type)
select p.org_id, p.id, 'prohibition'::public.check_type from public.people p
on conflict (person_id, type) do nothing;

create or replace function app.check_label(p_type public.check_type)
returns text language sql immutable set search_path = ''
as $$
  select case p_type
    when 'scope' then 'Role & requirements'
    when 'identity' then 'Identity'
    when 'right_to_work' then 'Right to work'
    when 'dbs' then 'DBS'
    when 'barred_list' then 'Children''s barred list'
    when 'prohibition' then 'Prohibition from teaching'
    when 'references' then 'References'
    when 'employment_history' then 'Employment history'
    when 'qualifications' then 'Qualifications'
    when 'overseas' then 'Overseas checks'
    when 'disqualification' then 'Disqualification'
    when 'safeguarding_training' then 'Safeguarding training'
    when 'first_aid' then 'Paediatric first aid'
  end;
$$;

-- The email of the team member who verified a check, for the central record.
-- Answers only an HR manager or owner of p_org, and only for someone who has
-- verified a check in that club.
create or replace function app.checker_email(p_user uuid, p_org uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select u.email from auth.users u
  where u.id = p_user
    and app.is_hr(p_org)
    and exists (select 1 from public.checks c where c.org_id = p_org and c.verified_by = p_user);
$$;
revoke all on function app.checker_email(uuid, uuid) from public, anon;
grant execute on function app.checker_email(uuid, uuid) to authenticated;

-- Existing columns stay first and unchanged; new ones are added at the end.
create or replace view public.central_record with (security_invoker = true) as
select
  p.org_id, p.id as person_id, p.first_name, p.last_name, p.status, p.work_area, p.setting, p.start_date,
  max(c.checked_on) filter (where c.type = 'identity')              as identity_checked_on,
  max(c.status::text) filter (where c.type = 'identity')            as identity_status,
  max(c.checked_on) filter (where c.type = 'right_to_work')         as right_to_work_checked_on,
  max(c.status::text) filter (where c.type = 'right_to_work')       as right_to_work_status,
  max(c.checked_on) filter (where c.type = 'dbs')                   as dbs_checked_on,
  max(c.reference) filter (where c.type = 'dbs')                    as dbs_certificate,
  max(c.status::text) filter (where c.type = 'dbs')                 as dbs_status,
  max(c.checked_on) filter (where c.type = 'barred_list')           as barred_list_checked_on,
  max(c.status::text) filter (where c.type = 'barred_list')         as barred_list_status,
  max(c.status::text) filter (where c.type = 'overseas')            as overseas_status,
  max(c.status::text) filter (where c.type = 'qualifications')      as qualifications_status,
  max(c.status::text) filter (where c.type = 'disqualification')    as disqualification_status,
  max(c.checked_on) filter (where c.type = 'safeguarding_training') as safeguarding_training_on,
  max(c.checked_on) filter (where c.type = 'first_aid')             as first_aid_on,
  min(c.review_on) filter (where c.review_on is not null)           as next_review_on,
  -- added for the full central record
  p.job_title,
  d.date_of_birth,
  d.home_address,
  max(c.method) filter (where c.type = 'identity')                  as identity_evidence,
  app.checker_email(max(c.verified_by::text) filter (where c.type = 'identity')::uuid, p.org_id)      as identity_checked_by,
  max(c.method) filter (where c.type = 'right_to_work')             as right_to_work_evidence,
  app.checker_email(max(c.verified_by::text) filter (where c.type = 'right_to_work')::uuid, p.org_id) as right_to_work_checked_by,
  max(c.method) filter (where c.type = 'dbs')                       as dbs_evidence,
  app.checker_email(max(c.verified_by::text) filter (where c.type = 'dbs')::uuid, p.org_id)           as dbs_checked_by,
  app.checker_email(max(c.verified_by::text) filter (where c.type = 'barred_list')::uuid, p.org_id)   as barred_list_checked_by,
  max(c.status::text) filter (where c.type = 'prohibition')         as prohibition_status,
  max(c.checked_on) filter (where c.type = 'prohibition')           as prohibition_checked_on,
  app.checker_email(max(c.verified_by::text) filter (where c.type = 'prohibition')::uuid, p.org_id)   as prohibition_checked_by,
  max(c.checked_on) filter (where c.type = 'overseas')              as overseas_checked_on,
  max(c.method) filter (where c.type = 'overseas')                  as overseas_evidence,
  max(c.checked_on) filter (where c.type = 'qualifications')        as qualifications_checked_on,
  max(c.method) filter (where c.type = 'qualifications')            as qualifications_evidence,
  max(c.status::text) filter (where c.type = 'references')          as references_status,
  max(c.checked_on) filter (where c.type = 'references')            as references_checked_on,
  max(c.checked_on) filter (where c.type = 'disqualification')      as disqualification_checked_on
from public.people p
join public.checks c on c.person_id = p.id
left join public.person_details d on d.person_id = p.id
where app.is_hr(p.org_id)
group by p.id, d.person_id;

revoke all on public.central_record from public, anon;
grant select on public.central_record to authenticated;
