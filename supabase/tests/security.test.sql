-- Security tests for the database rules.
-- Run against a disposable database:  npm run test:db
-- Each block switches to a test user, tries something, and fails loudly if the
-- outcome is not what the rules promise. Everything is rolled back at the end.

\set ON_ERROR_STOP on
\o /dev/null
begin;

create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

-- Become a user. aal2 = passed two-step sign-in.
create function tests.login(p_user uuid, p_aal text default 'aal2') returns void
language plpgsql as $$
begin
  -- A two-step session carries the time the code was entered (Supabase's "amr" claim).
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal,
      'amr', case when p_aal = 'aal2'
                  then json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint))
                  else '[]'::json end)::text, true);
end $$;

-- Two-step session whose code was entered an hour ago (the vault needs a fresher one).
create function tests.login_stale(p_user uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2',
      'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - 3600)))::text, true);
end $$;

create function tests.fails(p_sql text, p_expected text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_expected || '%' then return; end if;
    raise exception 'Expected error containing "%" but got "%" from: %', p_expected, sqlerrm, p_sql;
  end;
  raise exception 'Expected an error containing "%" but it succeeded: %', p_expected, p_sql;
end $$;

create function tests.equals(p_sql text, p_expected bigint, p_label text) returns void
language plpgsql as $$
declare v bigint;
begin
  execute p_sql into v;
  if v is distinct from p_expected then
    raise exception 'FAIL %: expected %, got %', p_label, p_expected, v;
  end if;
  raise notice 'ok - %', p_label;
end $$;

grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Test users
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@club-a.test'),
  ('00000000-0000-0000-0000-00000000000b', 'hr@club-a.test'),
  ('00000000-0000-0000-0000-00000000000c', 'recruiter@club-a.test'),
  ('00000000-0000-0000-0000-00000000000d', 'staff@club-a.test'),
  ('00000000-0000-0000-0000-00000000000e', 'owner@club-b.test'),
  ('00000000-0000-0000-0000-00000000000f', 'alex@applicant.test');

\set owner   '''00000000-0000-0000-0000-00000000000a''::uuid'
\set hr      '''00000000-0000-0000-0000-00000000000b''::uuid'
\set recr    '''00000000-0000-0000-0000-00000000000c''::uuid'
\set staff   '''00000000-0000-0000-0000-00000000000d''::uuid'
\set outsider '''00000000-0000-0000-0000-00000000000e''::uuid'
\set applicant '''00000000-0000-0000-0000-00000000000f''::uuid'

set local role authenticated;

-- ---------------------------------------------------------------- clubs ----
select tests.login(:owner, 'aal1');
select tests.fails($$ select public.create_organisation('Club A', 'club-a') $$, 'two-step');

select tests.login(:owner);
create temp table ids as select public.create_organisation('Club A', 'club-a') as org_a;
insert into public.memberships (org_id, user_id, role)
  select org_a, :hr, 'hr_manager'::public.org_role from ids union all
  select org_a, :recr, 'recruiter' from ids union all
  select org_a, :staff, 'staff' from ids;

-- Only an existing owner can set up another club. Club B is made for the outsider by the
-- database owner, the way a second club would be set up for someone new.
select tests.login(:outsider);
select tests.equals($$ select public.can_create_organisation()::int $$, 0, 'a stranger is not offered club set-up');
select tests.fails($$ select public.create_organisation('Club B', 'club-b') $$, 'existing club owner');
select tests.login(:owner);
select tests.equals($$ select public.can_create_organisation()::int $$, 1, 'an owner can set up another club');
reset role;
with club as (insert into public.organisations (name, slug) values ('Club B', 'club-b') returning id)
insert into public.memberships (org_id, user_id, role) select id, :outsider, 'owner'::public.org_role from club;
set local role authenticated;
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.organisations $$, 1, 'outsider only sees their own club');

select tests.login(:owner);
select tests.fails(format($$ delete from public.memberships where user_id = %L $$, :owner), 'at least one owner');

select tests.login(:recr);
select tests.fails(format($$ insert into public.memberships (org_id, user_id, role)
  select org_a, %L, 'owner' from ids $$, :outsider), 'row-level security');

-- --------------------------------------------------------------- people ----
select tests.login(:recr);
insert into public.people (org_id, first_name, last_name, email, work_area)
  select org_a, 'Sam', 'Example', 'sam@example.test', 'wraparound' from ids;
alter table ids add column person uuid;
update ids set person = (select id from public.people where email = 'sam@example.test');

select tests.equals($$ select count(*) from public.checks c join ids on c.person_id = ids.person $$, 13,
  'a new person gets all 13 checks');

select tests.login(:recr, 'aal1');
select tests.equals($$ select count(*) from public.people $$, 0,
  'a recruiter without two-step sign-in sees nobody');

select tests.login(:outsider);
select tests.equals($$ select count(*) from public.people $$, 0, 'another club sees nobody');
select tests.fails($$ insert into public.people (org_id, first_name, last_name)
  select org_a, 'X', 'Y' from ids $$, 'row-level security');

select tests.login(:staff);
select tests.equals($$ select count(*) from public.people $$, 0, 'staff do not see other people');

-- ------------------------------------------ personal details & qualifications ----
select tests.login(:hr);
insert into public.person_details (person_id, org_id, date_of_birth, home_address)
  select person, org_a, '1990-01-01', '1 Test Street' from ids;
select tests.equals($$ select count(*) from public.person_details $$, 1, 'HR can record personal details');
select tests.login(:recr);
select tests.equals($$ select count(*) from public.person_details $$, 0, 'recruiters can''t see personal details');
select tests.fails($$ insert into public.person_details (person_id, org_id) select person, org_a from ids $$, 'row-level security');
insert into public.qualifications (org_id, person_id, title, completed_on, expires_on)
  select org_a, person, 'Paediatric first aid', '2025-01-01', '2028-01-01' from ids;
select tests.equals($$ select count(*) from public.qualifications $$, 1, 'recruiters can record qualifications');
select tests.login(:staff);
select tests.equals($$ select count(*) from public.person_details $$, 0, 'staff can''t see personal details');
select tests.equals($$ select count(*) from public.qualifications $$, 0, 'staff can''t see other people''s qualifications');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.qualifications $$, 0, 'another club can''t see qualifications');

-- ------------------------------------------------- passport: not required ----
select tests.login(:recr);
select tests.fails($$ insert into public.passport_exemptions (org_id, person_id, item, reason)
  select org_a, person, 'first_aid', 'Office based, never with children' from ids $$, 'row-level security');
select tests.login(:hr);
insert into public.passport_exemptions (org_id, person_id, item, reason)
  select org_a, person, 'first_aid', 'Office based, never with children' from ids;
select tests.fails($$ insert into public.passport_exemptions (org_id, person_id, item, reason)
  select org_a, person, 'dbs', 'Not needed for this role' from ids $$, 'check constraint');
select tests.login(:recr);
select tests.equals($$ select count(*) from public.passport_exemptions $$, 1, 'recruiters can see what is marked not required');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.passport_exemptions $$, 0, 'another club can''t see passport exemptions');

-- --------------------------------------------------------------- checks ----
select tests.login(:recr);
select tests.fails($$ update public.checks set status = 'verified', checked_on = current_date
  where type = 'identity' and person_id = (select person from ids) $$, 'Only an HR manager');
update public.checks set status = 'requested' where type = 'dbs' and person_id = (select person from ids);

select tests.login(:hr);
select tests.fails($$ update public.checks set status = 'verified'
  where type = 'identity' and person_id = (select person from ids) $$, 'date the check');
select tests.fails($$ update public.checks set status = 'not_required', notes = 'Not needed for this role'
  where type = 'dbs' and person_id = (select person from ids) $$, 'always required');
update public.checks set status = 'verified', checked_on = current_date, method = 'Passport seen in person'
  where type = 'identity' and person_id = (select person from ids);
select tests.equals(format($$ select count(*) from public.checks where type = 'identity'
  and verified_by = %L and person_id = (select person from ids) $$, :hr), 1, 'verifier is recorded by the database');

select tests.login(:recr);
select tests.fails($$ update public.checks set status = 'pending'
  where type = 'identity' and person_id = (select person from ids) $$, 'verified check');

-- --------------------------------------------------------- applications ----
select tests.login(:recr);
insert into public.applications (org_id, person_id) select org_a, person from ids;
alter table ids add column application uuid;
update ids set application = (select id from public.applications limit 1);

select tests.equals($$ select count(*) from public.application_tasks where application_id = (select application from ids) $$,
  30, 'a new application gets the 30-step task list');
select tests.fails($$ update public.applications set start_approved_at = now() where id = (select application from ids) $$,
  'approve_start');
select tests.fails($$ update public.application_tasks set status = 'done'
  where key = 'vetting_review' and application_id = (select application from ids) $$, 'Only an HR manager');
select tests.fails($$ update public.application_tasks set status = 'not_applicable'
  where key = 'application_received' and application_id = (select application from ids) $$, 'cannot be marked not applicable');
select tests.fails($$ update public.application_tasks set title = 'Skip me'
  where key = 'application_received' and application_id = (select application from ids) $$, 'definition cannot be changed');
select tests.fails($$ select public.approve_start((select application from ids)) $$, 'Only an HR manager');

select tests.login(:hr);
select tests.fails($$ select public.approve_start((select application from ids)) $$, 'Cannot approve yet');

-- ----------------------------------------------------------- references ----
select tests.login(:recr);
insert into public.referee_requests (org_id, application_id, referee_name, referee_email)
  select org_a, application, 'Ref ' || n, 'ref' || n || '@example.test' from ids, generate_series(1, 2) n;
select tests.fails($$ update public.referee_requests set status = 'received', response = '{"x":1}' $$,
  'referee link');

create temp table tokens as
  select r.id, public.issue_reference_link(r.id) as token from public.referee_requests r;
grant select on tokens to anon;

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select tests.fails($$ select * from public.referee_requests $$, 'permission denied');
select tests.fails($$ select * from public.people $$, 'permission denied');
select tests.equals($$ select count(*) from tokens where public.reference_form(token) ->> 'candidate' = 'Sam Example' $$,
  2, 'referee link shows the candidate name');
select tests.equals($$ select count(*) from public.reference_form(repeat('0', 64)) where reference_form is not null $$,
  0, 'a made-up link shows nothing');
select tests.equals($$ select count(*) from tokens where public.submit_reference(token, '{"suitable":"yes"}') $$,
  2, 'referees can submit once');
select tests.equals($$ select count(*) from tokens where public.submit_reference(token, '{"suitable":"no"}') $$,
  0, 'a used link cannot be reused');
reset role;
set local role authenticated;

select tests.login(:recr);
select tests.fails($$ update public.referee_requests set status = 'verified' $$, 'Only an HR manager');
select tests.equals($$ select count(*) from public.referee_requests where status = 'received' $$, 2,
  'a reference missing the safeguarding answers waits for HR');

-- A reference with nothing to look into verifies itself when the referee sends it; anything raised waits for HR.
insert into public.referee_requests (org_id, application_id, referee_name, referee_email)
  select org_a, application, 'Auto ' || n, 'auto' || n || '@example.test' from ids, generate_series(1, 3) n;
create temp table auto_tokens as
  select r.referee_name, public.issue_reference_link(r.id) as token from public.referee_requests r where r.referee_name like 'Auto %';
grant select on auto_tokens to anon;
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select tests.equals($$ select count(*) from auto_tokens where referee_name = 'Auto 1' and public.submit_reference(token,
  '{"safeguarding_concerns":"no","disciplinary":"no","would_reemploy":"yes","skill_teamwork":"Good"}') $$, 1, 'a clean reference is accepted');
select tests.equals($$ select count(*) from auto_tokens where referee_name = 'Auto 2' and public.submit_reference(token,
  '{"safeguarding_concerns":"yes","disciplinary":"no","would_reemploy":"yes"}') $$, 1, 'a reference raising a concern is accepted');
select tests.equals($$ select count(*) from auto_tokens where referee_name = 'Auto 3' and public.submit_reference(token,
  '{"safeguarding_concerns":"no","disciplinary":"no","would_reemploy":"yes","skill_teamwork":"Poor"}') $$, 1, 'a reference with a poor rating is accepted');
reset role;
set local role authenticated;
select tests.login(:recr);
select tests.equals($$ select count(*) from public.referee_requests where referee_name = 'Auto 1' and status = 'verified'
  and reviewed_by is null and reviewed_at is not null $$, 1, 'a clean reference verifies itself, with no reviewer');
select tests.equals($$ select count(*) from public.referee_requests where referee_name in ('Auto 2', 'Auto 3') and status = 'received' $$, 2,
  'a concern or a poor rating waits for HR');
select tests.fails($$ update public.referee_requests set status = 'verified' where referee_name = 'Auto 2' $$, 'Only an HR manager');
select tests.fails($$ select app.reference_clean('{}'::jsonb) $$, 'permission denied');

-- ------------------------------------------- safeguarding and documents ----
select tests.login(:hr);
insert into public.safeguarding_declarations (org_id, application_id, has_disclosure, declared_on)
  select org_a, application, false, current_date from ids;
insert into public.documents (org_id, person_id, kind, storage_path, file_name, mime_type, size_bytes, sha256)
  select org_a, person, 'identity'::public.document_kind, org_a || '/' || person || '/passport', 'passport.pdf', 'application/pdf', 1000, repeat('a', 64) from ids union all
  select org_a, person, 'qualification', org_a || '/' || person || '/cert', 'cert.pdf', 'application/pdf', 1000, repeat('b', 64) from ids;
select tests.fails($$ insert into public.documents (org_id, person_id, kind, storage_path, file_name, mime_type, size_bytes, sha256)
  select org_a, person, 'other'::public.document_kind, 'elsewhere/file', 'x.pdf', 'application/pdf', 10, repeat('c', 64) from ids $$, 'check constraint');

insert into public.practical_observations (org_id, application_id, context, observed_on, ratings, overall)
  select org_a, application, 'schools', current_date, '{"safety": {"rag": "green", "note": "Good"}}'::jsonb, 'suitable' from ids;

select tests.login(:recr);
select tests.equals($$ select count(*) from public.practical_observations $$, 0, 'recruiters cannot read practical observations');
select tests.fails($$ insert into public.practical_observations (org_id, application_id, context, observed_on)
  select org_a, application, 'schools', current_date from ids $$, 'row-level security');
select tests.equals($$ select count(*) from public.safeguarding_declarations $$, 0, 'recruiters cannot read declarations');
select tests.equals($$ select count(*) from public.documents $$, 1, 'recruiters cannot see identity documents');
insert into storage.objects (bucket_id, name) select 'people-documents', org_a || '/' || person || '/passport' from ids;
insert into storage.objects (bucket_id, name) select 'people-documents', org_a || '/' || person || '/cert' from ids;
select tests.equals($$ select count(*) from storage.objects $$, 1, 'recruiters can only download unrestricted files');

select tests.login(:outsider);
select tests.fails($$ insert into storage.objects (bucket_id, name) select 'people-documents', org_a || '/x/y' from ids $$,
  'row-level security');
select tests.equals($$ select count(*) from storage.objects $$, 0, 'another club cannot download files');

-- The vault: ID, right-to-work and DBS files need a recent authenticator code
select tests.login_stale(:hr);
select tests.equals($$ select count(*) from storage.objects where bucket_id = 'people-documents' $$, 1,
  'HR without a recent code only reach non-vault files');
select tests.fails($$ select public.log_document_open(d.id) from public.documents d where d.kind = 'identity' $$,
  'authenticator code');
delete from storage.objects where name like '%/passport';   -- silently matches nothing without a recent code
select tests.login(:hr);
select tests.equals($$ select count(*) from storage.objects where bucket_id = 'people-documents' $$, 2,
  'HR with a recent code can open vault files (and the stale delete did nothing)');
alter table ids add column passport_doc uuid;
update ids set passport_doc = (select id from public.documents where kind = 'identity' and person_id = ids.person);
select public.log_document_open(d.id) from public.documents d where d.kind = 'identity';
select tests.equals($$ select count(*) from public.document_opens where kind = 'identity' and opened_by = auth.uid() $$, 1,
  'opening a vault file is logged');
select tests.fails($$ insert into public.document_opens (org_id, person_id, document_id, kind, opened_by)
  select org_a, person, gen_random_uuid(), 'identity', auth.uid() from ids $$, 'permission denied');
select tests.fails($$ delete from public.document_opens $$, 'permission denied');
-- References open from the vault too: HR, a recent code, and a line in the log.
select public.log_reference_open(r.id) from public.referee_requests r where r.referee_name = 'Auto 1';
select tests.equals($$ select count(*) from public.document_opens o join public.referee_requests r on r.id = o.document_id
  where o.kind = 'reference' and o.opened_by = auth.uid() and o.person_id = (select person from ids) $$, 1, 'opening a reference is logged');
select tests.fails($$ select public.log_reference_open(gen_random_uuid()) $$, 'Reference not found');
select tests.login_stale(:hr);
select tests.fails($$ select public.log_reference_open(r.id) from public.referee_requests r where r.referee_name = 'Auto 1' $$,
  'authenticator code');
select tests.login(:recr);
select tests.fails($$ select public.log_reference_open(r.id) from public.referee_requests r where r.referee_name = 'Auto 1' $$,
  'Reference not found');
select tests.login(:outsider);
select tests.fails($$ select public.log_reference_open(gen_random_uuid()) $$, 'Reference not found');
select tests.login(:recr);
select public.log_document_open(d.id) from public.documents d where d.kind = 'qualification';
select tests.fails($$ select public.log_document_open(passport_doc) from ids $$, 'Document not found');
select tests.equals($$ select count(*) from public.document_opens $$, 0, 'recruiters can''t read the open log');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.document_opens $$, 0, 'other clubs can''t read the open log');

-- ------------------------------------------------------ approval end-to-end ----
select tests.login(:hr);
-- Identity, right to work and DBS are needed (the barred list counts once the DBS is verified),
-- plus KCSIE in the last 12 months and allergies and anaphylaxis training in date.
update public.checks set status = 'verified', checked_on = current_date
  where person_id = (select person from ids) and type in ('identity', 'right_to_work', 'dbs') and status <> 'verified';
delete from public.qualifications where person_id = (select person from ids);
select tests.equals($$ select cardinality(public.start_blockers((select application from ids))) $$, 2,
  'with the three checks verified, the two training courses still block the start');
select tests.fails($$ select public.approve_start((select application from ids)) $$, 'Training: KCSIE');
insert into public.qualifications (org_id, person_id, title, completed_on)
  select org_a, person, 'KCSIE Part 1', current_date - 400 from ids;
insert into public.qualifications (org_id, person_id, category, title, completed_on, expires_on)
  select org_a, person, 'Allergy & anaphylaxis', 'EpiPen awareness', current_date - 800, current_date - 70 from ids;
select tests.equals($$ select cardinality(public.start_blockers((select application from ids))) $$, 2,
  'KCSIE older than a year and expired allergies training don''t count');
insert into public.passport_exemptions (org_id, person_id, item, reason)
  select org_a, person, item, 'Test: not required' from ids, unnest(array['safeguarding', 'allergy']) item;
select tests.equals($$ select cardinality(public.start_blockers((select application from ids))) $$, 2,
  'marking training not required on the passport doesn''t waive it for starting');
delete from public.passport_exemptions where person_id = (select person from ids);
insert into public.qualifications (org_id, person_id, title, completed_on)
  select org_a, person, 'Keeping Children Safe in Education 2026', current_date - 30 from ids;
select tests.equals($$ select cardinality(public.start_blockers((select application from ids))) $$, 1,
  'a KCSIE course from the last 12 months counts');
insert into public.qualifications (org_id, person_id, category, title, completed_on, expires_on)
  select org_a, person, 'Allergy & anaphylaxis', 'Allergies and anaphylaxis', current_date - 10, current_date + 355 from ids;
select tests.equals($$ select cardinality(public.start_blockers((select application from ids))) $$, 0,
  'checks and both courses are enough to start, with steps and references still open');
select tests.fails($$ select app.start_training_missing((select person from ids)) $$, 'permission denied');
update public.referee_requests set status = 'verified', review_notes = 'Confirmed by phone';
update public.application_tasks set status = 'done', result = case when decision then 'pass'::public.task_result else 'pending' end
  where application_id = (select application from ids);
update public.checks set status = 'verified', checked_on = current_date
  where person_id = (select person from ids) and status <> 'verified';

select tests.equals($$ select cardinality(public.start_blockers((select application from ids))) $$, 0, 'nothing blocks the start');
select public.approve_start((select application from ids));
select tests.equals($$ select count(*) from public.people where status = 'active' $$, 1, 'approved person becomes active');

update public.checks set status = 'needs_action' where type = 'first_aid' and person_id = (select person from ids);
select tests.equals($$ select count(*) from public.applications where start_approved_at is not null $$,
  1, 'clearance stays when a check that isn''t needed to start changes');
update public.checks set status = 'needs_action' where type = 'dbs' and person_id = (select person from ids);
select tests.equals($$ select count(*) from public.applications where start_approved_at is null and approval_revoked_reason like 'DBS check changed to "needs action"%' $$,
  1, 'clearance is withdrawn when the DBS check changes');

-- ----------------------------------------------------------------- team ----
select tests.login(:owner);
select tests.equals($$ select count(*) from public.team_members((select org_a from ids)) $$, 4, 'owner sees the team');
select tests.equals($$ select count(*) from ids where public.add_existing_member(org_a, 'nobody@example.test', 'recruiter') $$,
  0, 'unknown emails are not added (an invitation is sent instead)');
select tests.equals($$ select count(*) from public.team_not_signed_in((select org_a from ids)) t
  where t not in (select user_id from public.team_members((select org_a from ids))) $$, 0, 'only this club''s team is listed as not signed in');
select tests.login(:hr);
select tests.fails($$ select * from public.team_members((select org_a from ids)) $$, 'Only the club owner');
select tests.fails($$ select * from public.team_not_signed_in((select org_a from ids)) $$, 'Only the club owner');
select tests.fails(format($$ select public.add_existing_member(org_a, 'owner@club-b.test', 'owner') from ids $$), 'Only the club owner');


-- ----------------------------------------------------------------- zinc ----
select tests.login(:hr);
select tests.fails($$ select public.connect_zinc(org_a, 'key-aaaaaaaaaaaaaaaaaaaa', 'sig-aaaaaaaaaaaaaaaaaaaa') from ids $$, 'Only the club owner');
select tests.login(:owner);
select public.connect_zinc(org_a, 'zinc-api-key-0123456789', 'zinc-signing-0123456789') from ids;
select public.set_zinc_package(org_a, 'pkg_123', 'Enhanced DBS + Right to Work') from ids;
select tests.fails($$ select * from public.zinc_credentials((select org_a from ids)) $$, 'permission denied');

select tests.login(:hr);
select tests.equals($$ select count(*) from public.zinc_connections where package_id = 'pkg_123' $$, 1, 'HR can see the Zinc package');
select tests.fails($$ select * from public.zinc_credentials((select org_a from ids)) $$, 'permission denied');
select tests.fails($$ select * from vault.decrypted_secrets $$, 'permission denied');
select tests.fails($$ insert into public.screening_requests (org_id, person_id, package_id, package_name, status)
  select org_a, person, 'pkg_123', 'Pkg', 'completed' from ids $$, 'only be recorded by Zinc');
insert into public.screening_requests (org_id, person_id, package_id, package_name)
  select org_a, person, 'pkg_123', 'Enhanced DBS + Right to Work' from ids;
alter table ids add column screening uuid;
update ids set screening = (select id from public.screening_requests limit 1);
select tests.fails($$ insert into public.screening_requests (org_id, person_id, package_id, package_name)
  select org_a, person, 'pkg_123', 'Again' from ids $$, 'duplicate key');
select tests.fails($$ update public.screening_requests set status = 'completed', result = 'clear' $$, 'permission denied');
select tests.equals($$ select count(*) from public.screening_requests where status is null $$, 1, 'HR cannot write Zinc results');
select tests.fails($$ select public.apply_zinc_update(screening, repeat('a', 32), 'completed', 'all-clear', 'clear',
  '[]', null, null, null, null) from ids $$, 'permission denied');

select tests.login(:recr);
select tests.equals($$ select count(*) from public.screening_requests $$, 0, 'recruiters cannot see background checks');
select tests.equals($$ select count(*) from public.zinc_connections $$, 0, 'recruiters cannot see the Zinc connection');

reset role;
grant select on ids to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select tests.equals($$ select count(*) from public.zinc_credentials((select org_a from ids)) where api_key = 'zinc-api-key-0123456789' $$,
  1, 'the server can read the club''s Zinc key');
select tests.equals($$ select count(*) from public.zinc_credentials((select org_a from ids)) where signing_secret = 'zinc-signing-0123456789' $$,
  1, 'the server can read the club''s Zinc signing token when one was added');
select public.apply_zinc_update(screening, 'AbCdEfGhIjKlMnOpQrStUvWxYz012345', 'completed', 'all-clear', 'clear',
  '[{"type":"criminal-check","status":"clear"}]', null, '001234567890', '2026-11-30', 'enhanced') from ids;
select tests.fails($$ select public.apply_zinc_update(screening, 'ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ', 'completed', null, null,
  null, null, null, null, null) from ids $$, 'does not match');
reset role;
set local role authenticated;

select tests.login(:hr);
select tests.equals($$ select count(*) from public.screening_requests where result = 'clear' and dbs_certificate_number = '001234567890' $$,
  1, 'Zinc results recorded by the server are visible to HR');
select tests.equals($$ select count(*) from public.checks c join ids on c.person_id = ids.person
  where c.type = 'dbs' and c.status = 'verified' and c.verified_by is null $$, 0, 'Zinc never verifies a check by itself');
insert into public.screening_requests (org_id, person_id, package_id, package_name)
  select org_a, person, 'pkg_123', 'DBS renewal' from ids;
select tests.equals($$ select count(*) from public.screening_requests $$, 2, 'a finished request does not block a renewal');
delete from public.screening_requests where provider_request_id is not null;
select tests.equals($$ select count(*) from public.screening_requests $$, 2, 'requests Zinc knows about cannot be deleted');


-- ------------------------------------------------------ applicant portal ----
select tests.login(:recr);
insert into public.people (org_id, first_name, last_name, email)
  select org_a, 'Alex', 'Applicant', 'alex@applicant.test' from ids;
alter table ids add column alex uuid, add column alex_app uuid, add column alex_form uuid;
update ids set alex = (select id from public.people where email = 'alex@applicant.test');
select tests.fails(format($$ update public.people set user_id = %L where id = (select alex from ids) $$, :applicant),
  'managed by Onside Hub');
insert into public.applications (org_id, person_id) select org_a, alex from ids;
update ids set alex_app = (select id from public.applications where person_id = (select alex from ids));
insert into public.application_forms (org_id, application_id, person_id, role_title, club_name)
  select org_a, alex_app, person, 'Playworker', 'Club A' from ids;   -- wrong person on purpose
update ids set alex_form = (select id from public.application_forms where application_id = (select alex_app from ids));
select tests.equals($$ select count(*) from public.application_forms where person_id = (select alex from ids) $$, 1,
  'a form always belongs to the application''s own person');

reset role;
grant select on ids to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.link_person_login(alex, :applicant) from ids;
select tests.equals($$ select count(*) from ids where public.is_team_email('hr@club-a.test') $$, 1, 'team emails are recognised');
select tests.equals($$ select count(*) from ids where public.is_team_email('alex@applicant.test') $$, 0, 'applicant emails are not team emails');
select tests.fails(format($$ select public.link_person_login(alex, %L) from ids $$, :staff), 'already linked');
reset role;
set local role authenticated;
select tests.fails($$ select public.link_person_login((select alex from ids), auth.uid()) $$, 'permission denied');

-- The applicant signs in by emailed link: no two-step, no club membership.
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.people $$, 1, 'an applicant sees only their own person record');
select tests.equals($$ select count(*) from public.application_forms $$, 1, 'an applicant sees only their own form');
select tests.equals($$ select count(*) from public.applications $$, 1, 'an applicant sees their own application');
select tests.equals($$ select count(*) from public.application_tasks $$, 0, 'an applicant cannot see recruitment steps');
select tests.equals($$ select count(*) from public.referee_requests $$, 0, 'an applicant cannot see references');
select tests.equals($$ select count(*) from public.documents $$, 0, 'an applicant cannot see documents');
update public.application_forms set data = '{"statement":"I love sport"}';
select tests.fails($$ update public.application_forms set status = 'accepted' $$, 'only submit');
select tests.fails($$ update public.application_forms set role_title = 'Manager' $$, 'cannot be changed');
select tests.fails($$ update public.application_forms set review_note = 'fine' $$, 'Only the club');
update public.application_forms set status = 'submitted';
select tests.equals($$ select count(*) from public.application_forms where submitted_at is not null $$, 1, 'submitting is time-stamped');
select tests.fails($$ update public.application_forms set data = '{"statement":"changed"}' $$, 'can no longer be changed');
select tests.fails($$ insert into public.safeguarding_declarations (org_id, application_id, has_disclosure, declared_on)
  select org_a, alex_app, false, current_date from ids $$, 'row-level security');

select tests.login(:recr);
select tests.fails($$ update public.application_forms set data = '{}' where id = (select alex_form from ids) $$, 'Only the applicant');
select tests.fails($$ update public.application_forms set status = 'changes_requested' where id = (select alex_form from ids) $$,
  'what to change');
update public.application_forms set status = 'changes_requested', review_note = 'Please explain the gap in 2024'
  where id = (select alex_form from ids);

select tests.login(:applicant, 'aal1');
update public.application_forms set data = '{"statement":"I love sport","gaps":"Travelling"}', status = 'submitted';

select tests.login(:recr);
update public.application_forms set status = 'accepted' where id = (select alex_form from ids);
update public.application_tasks set status = 'done', result = 'pass'
  where application_id = (select alex_app from ids) and key = 'shortlist_decision';

select tests.login(:applicant, 'aal1');
select tests.fails($$ insert into public.safeguarding_declarations (org_id, application_id, has_disclosure, details, declared_on)
  select org_a, alex_app, true, 'some details', current_date from ids $$, 'HR will contact you');
insert into public.safeguarding_declarations (org_id, application_id, has_disclosure, declared_on)
  select org_a, alex_app, true, current_date from ids;
select tests.equals($$ select count(*) from public.safeguarding_declarations $$, 1, 'an applicant sees only their own declaration');

select tests.login(:hr);
select tests.equals($$ select count(*) from public.safeguarding_declarations where has_disclosure $$, 1, 'HR sees the applicant''s declaration');
update public.application_tasks set status = 'done' where application_id = (select alex_app from ids) and key = 'safeguarding_declaration';
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from ids where app.applicant_can_declare(alex_app) $$, 0,
  'the declaration locks once HR has reviewed it');

-- Candidates add their own referees from the portal, and can't touch one HR has contacted.
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.my_open_applications() m join ids on m.application_id = ids.alex_app $$, 1,
  'an applicant sees their own open application');
select public.save_my_referee(alex_app, null, 'Rita Referee', 'Rita@Ref.test', 'Old Club', 'Coach') from ids;
select tests.equals($$ select count(*) from public.my_referees() where referee_email = 'rita@ref.test' and can_change $$, 1,
  'an applicant can add a referee');
select tests.equals($$ select count(*) from public.referee_requests $$, 0, 'an applicant still cannot read references directly');
select tests.fails($$ select public.save_my_referee(gen_random_uuid(), null, 'X', 'x@x.test', null, null) $$, 'Application not found');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.my_referees() $$, 0, 'nobody else sees an applicant''s referees');
select tests.fails($$ select public.save_my_referee(alex_app, null, 'X', 'x@x.test', null, null) from ids $$, 'Application not found');
select tests.login(:recr);
select tests.equals($$ select count(*) from public.referee_requests where referee_email = 'rita@ref.test' and from_applicant $$, 1,
  'HR sees a referee the applicant added');
select count(public.issue_reference_link(id)) from public.referee_requests where referee_email = 'rita@ref.test';
select tests.login(:applicant, 'aal1');
select tests.fails($$ select public.remove_my_referee(id) from public.my_referees() where referee_email = 'rita@ref.test' $$,
  'already been contacted');
select tests.fails($$ select public.save_my_referee(m.application_id, m.id, 'Changed', 'c@c.test', null, null)
  from public.my_referees() m where m.referee_email = 'rita@ref.test' $$, 'already been contacted');

-- The file backup bucket has no policies: nobody signed in can see or add to it, not even an owner.
reset role;
insert into storage.objects (bucket_id, name) values ('files-backup', 'people-documents/test/backup-check');
set local role authenticated;
select tests.login(:owner);
select tests.equals($$ select count(*) from storage.objects where bucket_id = 'files-backup' $$, 0, 'an owner cannot read the file backup');
select tests.fails($$ insert into storage.objects (bucket_id, name) values ('files-backup', 'x/y') $$, 'row-level security');

-- move_shift() runs as the caller: someone outside the club can't reach a shift.
select tests.login(:outsider);
select tests.fails($$ select public.move_shift(gen_random_uuid(), 'one', alex, '09:00', '10:00', 'Club', '') from ids $$,
  'no longer on the rota');

-- person_page() runs as the caller: another club gets nothing back.
select tests.login(:outsider);
select tests.equals($$ select count(*) from ids where public.person_page(org_a, alex) -> 'person' <> 'null'::jsonb $$, 0,
  'person_page shows another club nothing');
select tests.equals($$ select count(*) from ids where jsonb_array_length(public.person_page(org_a, alex) -> 'checks') > 0 $$, 0,
  'person_page shows another club no checks');

select tests.login(:outsider);
select tests.equals($$ select count(*) from public.application_forms $$, 0, 'another club cannot see application forms');
select tests.equals($$ select count(*) from public.practical_observations $$, 0, 'another club cannot see practical observations');


-- ------------------------------------------------- contracts & signatures ----
select tests.login(:hr);
insert into public.document_templates (org_id, kind, title, body, requires_countersign)
  select org_a, 'contract', 'Employment contract', E'# Your details\n\nDear {{firstName}}, you join {{club}} as {{role}} at £{{pay}} an hour.', true from ids;
alter table ids add column contract_t uuid, add column contract_r uuid, add column policy_t uuid, add column policy_r uuid;
update ids set contract_t = (select id from public.document_templates where kind = 'contract');
select tests.fails($$ update public.document_templates set body = 'changed' $$, 'new version');
select tests.fails($$ select public.send_document(contract_t, alex, alex_app, '{"role":"Playworker"}') from ids $$, 'Fill in: pay');
select tests.fails($$ select public.send_document(contract_t, alex, alex_app, '{"role":"{{pay}}","pay":"11.50"}') from ids $$, 'not allowed');
update ids set contract_r = (select public.send_document(contract_t, alex, alex_app,
  '{"role":"Playworker","pay":"11.50","firstName":"Someone else"}') from ids);
select tests.equals($$ select count(*) from public.signature_requests
  where body like '%Dear Alex, you join Club A as Playworker at £11.50 an hour.%'
    and document_sha256 = encode(extensions.digest(convert_to(body, 'UTF8'), 'sha256'), 'hex') $$,
  1, 'the document is filled in and fingerprinted by the database (record values win)');
select tests.fails($$ select public.send_document(contract_t, alex, alex_app, '{"role":"Playworker","pay":"11.50"}') from ids $$,
  'already waiting');

select tests.login(:recr);
select tests.equals($$ select count(*) from public.signature_requests $$, 0, 'recruiters cannot see contracts');
select tests.equals($$ select count(*) from public.document_templates $$, 0, 'recruiters cannot see templates');
select tests.fails($$ select public.send_document(contract_t, alex, alex_app, '{}') from ids $$, 'Only an HR manager');

select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.signature_requests $$, 1, 'the applicant sees the contract sent to them');
select tests.fails($$ select public.sign_document(contract_r, 'Alex Applicant', false) from ids $$, 'Confirm the statement');
select tests.fails($$ select public.sign_document(contract_r, 'A Applicant', true) from ids $$, 'exactly as it appears');
select tests.fails($$ update public.signature_requests set status = 'completed' $$, 'permission denied');
select public.sign_document(contract_r, '  alex   APPLICANT ', true, '203.0.113.9', 'Test browser') from ids;
select tests.equals($$ select count(*) from public.signature_requests where status = 'awaiting_employer' and employee_ip = '203.0.113.9' $$,
  1, 'employee signature recorded; contract waits for the employer');
select tests.fails($$ select public.sign_document(contract_r, 'Alex Applicant', true) from ids $$, 'isn''t waiting');

select tests.login(:recr);
select tests.fails($$ select public.sign_document(contract_r, 'Rec Ruiter', true) from ids $$, 'Document not found');
select tests.login(:hr);
select public.sign_document(contract_r, 'Helen HR', true) from ids;
select tests.equals($$ select count(*) from public.signature_requests where status = 'completed' and employer_name = 'Helen HR' $$,
  1, 'HR countersigns the contract');
select tests.equals($$ select count(*) from public.application_tasks
  where application_id = (select alex_app from ids) and key = 'contract_complete' and status = 'done' $$,
  1, 'a signed contract ticks the contract step');

-- A Training Agreement is signed and countersigned like a contract, but is not the employment contract.
update public.application_tasks set status = 'todo'
  where application_id = (select alex_app from ids) and key = 'contract_complete';
insert into public.document_templates (org_id, kind, title, body, requires_countersign)
  select org_a, 'contract', 'Training Agreement', E'# Training\n\n{{name}} will study {{course}}. Maximum recoverable cost £{{maxCost}}.', true from ids;
alter table ids add column training_t uuid, add column training_r uuid;
update ids set training_t = (select id from public.document_templates where title = 'Training Agreement');
update ids set training_r = (select public.send_document(training_t, alex, alex_app, '{"course":"Level 3 Sports Coaching","maxCost":"900"}') from ids);
select tests.login(:applicant, 'aal1');
select public.sign_document(training_r, 'Alex Applicant', true, '203.0.113.9', 'Test browser') from ids;
select tests.login(:hr);
select public.sign_document(training_r, 'Helen HR', true) from ids;
select tests.equals($$ select count(*) from public.signature_requests where title = 'Training Agreement' and status = 'completed' $$,
  1, 'a training agreement is signed and countersigned like a contract');
select tests.equals($$ select count(*) from public.application_tasks
  where application_id = (select alex_app from ids) and key = 'contract_complete' and status = 'done' $$,
  0, 'signing a training agreement does not tick the employment contract step');

-- The Employee Handbook is long: templates take well over 100,000 characters.
insert into public.document_templates (org_id, kind, title, body, requires_countersign)
  select org_a, 'policy', 'Employee Handbook', repeat('A paragraph of handbook text. ', 4000), false from ids;
select tests.equals($$ select count(*) from public.document_templates where title = 'Employee Handbook' and char_length(body) > 100000 $$,
  1, 'a handbook of over 100,000 characters can be saved');
select tests.fails($$ insert into public.document_templates (org_id, kind, title, body, requires_countersign)
  select org_a, 'policy', 'Far too long', repeat('x', 400001), false from ids $$, 'violates check constraint');

-- New version replaces the old one.
insert into public.document_templates (org_id, family_id, kind, title, body, requires_countersign)
  select org_a, (select family_id from public.document_templates where id = contract_t), 'contract', 'Employment contract',
         'Dear {{firstName}}, version two.', true from ids;
select tests.equals($$ select count(*) from public.document_templates where is_active and version = 2 $$, 1, 'a new version becomes the active one');
select tests.fails($$ select public.send_document(contract_t, person, null, '{"role":"x","pay":"1"}') from ids $$, 'replaced by a newer version');

-- A policy uploaded as a PDF, acknowledged without countersigning.
insert into storage.objects (bucket_id, name) select 'club-documents', org_a || '/templates/policy.pdf' from ids;
insert into public.document_templates (org_id, kind, title, file_path, file_sha256, requires_countersign)
  select org_a, 'policy', 'Code of Conduct', org_a || '/templates/policy.pdf', repeat('d', 64), false from ids;
update ids set policy_t = (select id from public.document_templates where title = 'Code of Conduct');
update ids set policy_r = (select public.send_document(policy_t, alex, alex_app, null) from ids);

select tests.login(:outsider);
select tests.fails($$ insert into storage.objects (bucket_id, name) select 'club-documents', org_a || '/templates/x.pdf' from ids $$,
  'row-level security');
select tests.equals($$ select count(*) from storage.objects where bucket_id = 'club-documents' $$, 0, 'other clubs cannot open policy files');
select tests.equals($$ select count(*) from public.signature_requests $$, 0, 'other clubs cannot see signatures');

select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from storage.objects where bucket_id = 'club-documents' $$, 1, 'the applicant can open a policy sent to them');
select public.sign_document(policy_r, 'Alex Applicant', true) from ids;

select tests.login(:hr);
select tests.equals($$ select count(*) from public.application_tasks
  where application_id = (select alex_app from ids) and key = 'employment_policies' and status = 'done' $$,
  1, 'signing every policy sent ticks the policies step');
select public.send_document((select id from public.document_templates where is_active and title = 'Employment contract'), person, null, null) from ids;
select tests.login(:recr);
select tests.fails($$ select public.void_document((select id from public.signature_requests where status = 'awaiting_employee'), 'Sent in error') $$,
  'Only an HR manager');
select tests.login(:hr);
select tests.fails($$ select public.void_document((select id from public.signature_requests where status = 'awaiting_employee'), 'no') $$,
  'Give a reason');
select public.void_document((select id from public.signature_requests where status = 'awaiting_employee'), 'Sent in error');
select tests.equals($$ select count(*) from public.signature_requests where status = 'voided' $$, 1, 'HR can withdraw a document');

-- ---------------------------------------------------------- audit trail ----
select tests.login(:recr);
select tests.equals($$ select count(*) from public.audit_log $$, 0, 'recruiters cannot read the audit trail');
select tests.login(:hr);
select tests.equals($$ select (count(*) > 10)::int from public.audit_log $$, 1, 'HR can read the audit trail');
select tests.fails($$ delete from audit.events $$, 'permission denied');
reset role;
select tests.fails($$ delete from audit.events $$, 'cannot be changed');

reset role;
update public.people set user_id = :staff where id = (select person from ids);   -- link Sam to the staff login
set local role authenticated;
select tests.login(:staff);
select tests.equals($$ select count(*) from public.people $$, 1, 'staff can see their own record');
select tests.equals($$ select count(*) from public.checks $$, 13, 'staff can see their own check statuses');
select tests.equals($$ select count(*) from public.documents $$, 0, 'staff cannot see documents');


-- ---------------------------------------------------------- annual leave ----
-- Dates are far in the future so these tests don't depend on today's date.
-- 2030-12-25 and 2031-01-01 are Wednesdays; 2031-02-17 is a Monday.
set local role authenticated;
select tests.login(:hr);
insert into public.leave_years (org_id, starts_on, full_time_days, full_time_week)
  select org_a, '2030-09-01', 28, 5 from ids;
alter table ids add column ly uuid, add column sam_year uuid;
update ids set ly = (select id from public.leave_years where starts_on = '2030-09-01');
select tests.fails($$ insert into public.leave_years (org_id, starts_on) select org_a, '2031-03-01' from ids $$, 'overlaps');
insert into public.bank_holidays (org_id, day, label) select org_a, d::date, 'Bank holiday' from ids,
  unnest(array['2030-12-25', '2030-12-26', '2031-01-01']) d;
insert into public.leave_closures (org_id, leave_year_id, starts_on, ends_on, label, charged)
  select org_a, ly, '2030-12-23', '2031-01-01', 'Christmas closure', true from ids;
insert into public.school_holidays (org_id, leave_year_id, starts_on, ends_on, label)
  select org_a, ly, '2031-02-17', '2031-02-21', 'February half term' from ids;
-- Sam works Monday to Wednesday: 28 × 3 ÷ 5 = 16.8 days.
insert into public.staff_leave_years (org_id, person_id, leave_year_id, working_days, term_time_only)
  select org_a, person, ly, '{1,2,3}', true from ids;
update ids set sam_year = (select id from public.staff_leave_years where person_id = (select person from ids));
select tests.equals($$ select (allowance_days * 10)::int from public.staff_leave_years where id = (select sam_year from ids) $$,
  168, 'part-time allowance is pro rata (16.8 days)');
select tests.equals($$ select closure_days from public.leave_balances where staff_year_id = (select sam_year from ids) $$,
  4, 'charged closure days skip bank holidays and non-working days');

select tests.login(:staff, 'aal1');
insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on, reason)
  select org_a, sam_year, '2031-02-17', '2031-02-21', 'Half term' from ids;
select tests.equals($$ select days from public.leave_requests where starts_on = '2031-02-17' $$, 3,
  'a request counts only the person''s working days');
select tests.equals($$ select count(*) from public.leave_requests where outside_school_holidays $$, 0,
  'half-term leave is inside school holidays');
select tests.fails($$ insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on)
  select org_a, sam_year, '2031-02-19', '2031-02-25' from ids $$, 'already have leave');
select tests.fails($$ insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on)
  select org_a, sam_year, '2031-02-20', '2031-02-21' from ids $$, 'don’t include any of your working days');
select tests.fails($$ insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on)
  select org_a, sam_year, '2031-09-01', '2031-09-02' from ids $$, 'Choose dates between');
insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on)
  select org_a, sam_year, '2031-03-03', '2031-03-05' from ids;
select tests.equals($$ select count(*) from public.leave_requests where outside_school_holidays $$, 1,
  'term-time leave outside school holidays is flagged');
select tests.fails($$ update public.leave_requests set status = 'approved' $$, 'permission denied');
select tests.fails($$ select public.decide_leave((select id from public.leave_requests limit 1), true) from ids $$, 'Only an HR manager');

select tests.login(:applicant, 'aal1');
select tests.fails($$ insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on)
  select org_a, sam_year, '2031-04-07', '2031-04-08' from ids $$, 'row-level security');
select tests.equals($$ select count(*) from public.leave_requests $$, 0, 'other people can''t see someone''s leave');

select tests.login(:recr);
select tests.equals($$ select count(*) from public.leave_requests $$, 0, 'recruiters can''t see leave');

select tests.login(:hr);
select public.decide_leave((select id from public.leave_requests where starts_on = '2031-02-17'), true, 'Enjoy');
select tests.equals($$ select (remaining_days * 10)::int from public.leave_balances where staff_year_id = (select sam_year from ids) $$,
  98, 'balance = 16.8 allowance − 4 closure − 3 approved');
insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on)
  select org_a, sam_year, '2031-03-10', '2031-06-30' from ids;
select tests.fails($$ select public.decide_leave((select id from public.leave_requests where starts_on = '2031-03-10'), true) $$,
  'Not enough leave left');
select public.decide_leave((select id from public.leave_requests where starts_on = '2031-03-10'), false, 'Too long');

select tests.login(:staff, 'aal1');
select public.withdraw_leave((select id from public.leave_requests where starts_on = '2031-03-03'));
select public.withdraw_leave((select id from public.leave_requests where starts_on = '2031-02-17'));
select tests.equals($$ select count(*) from public.leave_requests where status = 'approved' and cancel_requested $$, 1,
  'cancelling approved leave needs HR');
select tests.login(:hr);
select public.decide_leave((select id from public.leave_requests where starts_on = '2031-02-17'), true, 'Cancelled as asked');
select tests.equals($$ select (remaining_days * 10)::int from public.leave_balances where staff_year_id = (select sam_year from ids) $$,
  128, 'cancelled leave goes back into the balance');

select tests.login(:outsider);
select tests.equals($$ select count(*) from public.leave_years $$, 0, 'other clubs can''t see leave calendars');


-- -------------------------------------------------------------- franchise ----
select tests.login(:owner);
insert into public.franchises (org_id, name) select org_a, 'East Warwickshire' from ids;
alter table ids add column fr uuid, add column henry uuid, add column quinton uuid, add column nov uuid;
update ids set fr = (select id from public.franchises where name = 'East Warwickshire');
insert into public.franchise_rates (org_id, franchise_id, from_month, rate_percent) select org_a, fr, '2026-08-01', 8.5 from ids;
insert into public.franchise_rates (org_id, franchise_id, from_month, rate_percent) select org_a, fr, '2026-12-01', 10 from ids;
insert into public.franchise_settings (org_id, franchise_id, name, starts_on) select org_a, fr, 'Henry Hinde', '2026-11-05' from ids;
select tests.fails($$ insert into public.franchise_settings (org_id, franchise_id, name, msf_exempt) select org_a, fr, 'Quinton', true from ids $$,
  'check constraint');
insert into public.franchise_settings (org_id, franchise_id, name, msf_exempt, exempt_reason)
  select org_a, fr, 'Quinton', true, 'Owner agreement during handover' from ids;
update ids set henry = (select id from public.franchise_settings where name = 'Henry Hinde'),
               quinton = (select id from public.franchise_settings where name = 'Quinton');

select tests.login(:hr);
select tests.equals($$ select count(*) from public.franchises $$, 0, 'HR managers don''t see franchises without finance access');
select tests.fails($$ select public.import_sales_month(henry, '2026-11-01', '[{"kind":"order"}]', '', '', false) from ids $$, 'Only the owner or finance');

select tests.login(:owner);
update public.memberships set can_finance = true where user_id = :hr;
select tests.login(:hr);
select tests.equals($$ select count(*) from public.franchises $$, 1, 'finance access is granted by the owner');
update public.memberships set can_finance = true where user_id = :recr;   -- only owners can; silently nothing
select tests.login(:recr);
select tests.equals($$ select count(*) from public.franchises $$, 0, 'only owners can grant finance access');

select tests.login(:hr);

-- November 2026, Henry Hinde (from 5 Nov): an order on 2 Nov is before the handover.
update ids set nov = (select public.import_sales_month(henry, '2026-11-01', '[
  {"kind":"order","order_no":99,"customer":"Before Handover","payment_method":"Stripe","occurred_on":"2026-11-02","amount_pence":1000},
  {"kind":"order","order_no":103,"reference":"cccc","customer":"Customer Three","payment_method":"Stripe","occurred_on":"2026-11-12","amount_pence":6875},
  {"kind":"order","order_no":102,"reference":"bbbb","customer":"Customer Two","payment_method":"Not stated","occurred_on":"2026-11-11","amount_pence":625},
  {"kind":"order","order_no":101,"reference":"aaaa","customer":"Customer One","payment_method":"Stripe","occurred_on":"2026-11-10","amount_pence":0},
  {"kind":"refund","entry_id":39,"order_no":101,"reference":"aaaa","customer":"Customer One","payment_method":"Refund","occurred_on":"2026-11-11","amount_pence":625}
]', 'orders paste', 'ledger paste', false) from ids);
select tests.equals($$ select sales_pence from public.msf_lines where setting_id = (select henry from ids) $$, 7500,
  'sales are order totals inside the setting''s dates');
select tests.equals($$ select refund_pence from public.msf_lines where setting_id = (select henry from ids) $$, 625,
  'refunds are recorded as evidence');
select tests.equals($$ select fee_pence from public.msf_lines where setting_id = (select henry from ids) $$, 638,
  'MSF = 8.5% of £75.00 = £6.38 (refunds not deducted again)');
select tests.fails($$ select public.import_sales_month(henry, '2026-11-01',
  '[{"kind":"order","order_no":1,"customer":"x","payment_method":"Stripe","occurred_on":"2026-11-03","amount_pence":1}]', '', '', false) from ids $$,
  'already been imported');
select tests.fails($$ select public.import_sales_month(henry, '2026-11-01',
  '[{"kind":"order","order_no":1,"customer":"x","payment_method":"Stripe","occurred_on":"2026-12-03","amount_pence":1}]', '', '', true) from ids $$,
  'outside the month');
select tests.fails($$ insert into public.sales_lines (org_id, sales_month_id, kind, order_no, customer, payment_method, occurred_on, amount_pence)
  select org_a, nov, 'order', 1, 'x', 'Stripe', '2026-11-03', 100000 from ids $$, 'permission denied');

select tests.fails($$ select public.set_sales_line_excluded((select id from public.sales_lines where order_no = 103), true) $$, 'Give a reason');
select public.set_sales_line_excluded((select id from public.sales_lines where order_no = 103), true, 'Duplicate booking');
select tests.equals($$ select fee_pence from public.msf_lines where setting_id = (select henry from ids) $$, 53,
  'excluding an entry recalculates the fee (8.5% of £6.25)');

-- A December import uses the new 10% rate; an exempt setting pays nothing.
select public.import_sales_month(henry, '2026-12-01',
  '[{"kind":"order","order_no":200,"customer":"A","payment_method":"Stripe","occurred_on":"2026-12-01","amount_pence":10000}]', 'o', 'l', false) from ids;
select tests.equals($$ select fee_pence from public.msf_lines where setting_id = (select henry from ids) and month = '2026-12-01' $$, 1000,
  'the rate in force for the month is used');
select public.import_sales_month(quinton, '2026-12-01',
  '[{"kind":"order","order_no":300,"customer":"B","payment_method":"Stripe","occurred_on":"2026-12-02","amount_pence":50000}]', 'o', 'l', false) from ids;
select tests.equals($$ select fee_pence from public.msf_lines where setting_id = (select quinton from ids) $$, 0, 'exempt settings pay no fee');

-- A setting can have its own rate from a month; a later row with no rate goes back to the franchise rate.
insert into public.setting_rates (org_id, setting_id, from_month, rate_percent) select org_a, henry, '2026-12-01', 5 from ids;
select tests.equals($$ select fee_pence from public.msf_lines where setting_id = (select henry from ids) and month = '2026-12-01' $$, 500,
  'a setting''s own rate overrides the franchise rate (5% of £100)');
select tests.equals($$ select count(*) from public.msf_lines where setting_id = (select henry from ids) and month = '2026-12-01' and rate_source = 'setting' $$, 1,
  'the statement says the setting''s own rate was used');
select tests.equals($$ select fee_pence from public.msf_lines where setting_id = (select henry from ids) and month = '2026-11-01' $$, 53,
  'earlier months keep the franchise rate');
select tests.fails($$ update public.franchises set contact_email = 'not an email' $$, 'check constraint');

-- One-export (ledger) months: MSF is on net income, payments in minus refunds out.
select public.import_sales_month(henry, '2027-01-01', '[
  {"kind":"order","entry_id":1,"order_no":400,"customer":"A","payment_method":"Stripe","occurred_on":"2027-01-04","amount_pence":10000},
  {"kind":"order","entry_id":2,"order_no":401,"customer":"B","payment_method":"Tax Free Childcare","occurred_on":"2027-01-05","amount_pence":5000},
  {"kind":"refund","entry_id":3,"order_no":400,"customer":"A","payment_method":"Refund","occurred_on":"2027-01-06","amount_pence":2000}
]', '', 'ledger paste', false, 'ledger') from ids;
select tests.equals($$ select sales_pence from public.msf_lines where setting_id = (select henry from ids) and month = '2027-01-01' $$, 13000,
  'ledger months: sales are net of refunds (£150 in, £20 refunded)');
select tests.equals($$ select fee_pence from public.msf_lines where setting_id = (select henry from ids) and month = '2027-01-01' $$, 650,
  'MSF on net income (5% of £130)');
select tests.equals($$ select sales_pence from public.msf_lines where setting_id = (select henry from ids) and month = '2026-11-01' $$, 625,
  'two-export months are unchanged (refunds not deducted again)');
alter table ids add column jan uuid;
update ids set jan = (select m.id from public.sales_months m where m.setting_id = ids.henry and m.month = '2027-01-01');
select tests.login(:recr);
select tests.fails($$ select public.delete_sales_month(jan) from ids $$, 'Only the owner or finance');
select tests.login(:hr);
select public.delete_sales_month(jan) from ids;
select tests.equals($$ select count(*) from public.sales_months m, ids where m.setting_id = ids.henry and m.month = '2027-01-01' $$, 0,
  'finance can remove an imported month');
select tests.fails($$ select public.import_sales_month(henry, '2027-02-01',
  '[{"kind":"order","order_no":1,"customer":"x","payment_method":"Stripe","occurred_on":"2027-02-03","amount_pence":1}]', '', '', false, 'guess') from ids $$,
  'Choose how the sales were exported');

select tests.login(:recr);
select tests.equals($$ select count(*) from public.msf_lines $$, 0, 'recruiters can''t see franchise figures');
select tests.equals($$ select count(*) from public.setting_rates $$, 0, 'recruiters can''t see setting rates');
select tests.login(:staff, 'aal1');
select tests.equals($$ select count(*) from public.sales_lines $$, 0, 'staff can''t see franchise sales');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.msf_lines $$, 0, 'other clubs can''t see franchise figures');


-- --------------------------------------------------- sites and Pulse ----
select tests.login(:recr);
select tests.fails($$ insert into public.sites (org_id, name) select org_a, 'Brookhurst' from ids $$, 'row-level security');
select tests.login(:owner);
insert into public.sites (org_id, name) select org_a, 'Brookhurst' from ids;
alter table ids add column brookhurst uuid;
update ids set brookhurst = (select id from public.sites where name = 'Brookhurst');
update public.memberships set can_operations = true where user_id = :hr;

select tests.login(:hr);
-- Breakfast 10/30, 30/30 (full), closed, 5 (no capacity), 0; Kids Club 20/40 × 5. Gross £60.50 + £300.
insert into public.weekly_reports (org_id, site_id, week_start, rows)
  select org_a, brookhurst, '2026-11-02', '[
    {"name":"Breakfast Club","group":"Breakfast","gross":60.5,"days":[
      {"booked":10,"capacity":30},{"booked":30,"capacity":30},{"booked":0,"capacity":null,"closed":true},
      {"booked":5,"capacity":null},{"booked":0,"capacity":null}]},
    {"name":"Kids Club","group":"After school","gross":300,"days":[
      {"booked":20,"capacity":40},{"booked":20,"capacity":40},{"booked":20,"capacity":40},
      {"booked":20,"capacity":40},{"booked":20,"capacity":40}]}]' from ids;
select tests.equals($$ select bookings from public.weekly_report_totals $$, 145, 'Pulse totals: bookings');
select tests.equals($$ select capacity from public.weekly_report_totals $$, 260, 'Pulse totals: capacity only where given');
select tests.equals($$ select booked_with_capacity from public.weekly_report_totals $$, 140, 'Pulse totals: bookings with a capacity');
select tests.equals($$ select full_sessions from public.weekly_report_totals $$, 1, 'Pulse totals: full sessions');
select tests.equals($$ select gross_pence from public.weekly_report_totals $$, 36050, 'Pulse totals: gross');
select tests.fails($$ insert into public.weekly_reports (org_id, site_id, week_start, rows)
  select org_a, brookhurst, '2026-11-03', '[{"name":"x"}]' from ids $$, 'check constraint');

select tests.login(:recr);
select tests.equals($$ select count(*) from public.weekly_reports $$, 0, 'Pulse needs operations access');
select tests.login(:staff, 'aal1');
select tests.equals($$ select count(*) from public.sites $$, 1, 'staff can see their club''s site names');
select tests.equals($$ select count(*) from public.weekly_reports $$, 0, 'staff can''t see Pulse');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.sites $$, 0, 'other clubs can''t see sites');

-- --------------------------------------------------- profit share ----
select tests.equals($$ select public.profit_school_share(2, 2500) $$, 1, 'half a penny rounds up');
select tests.equals($$ select public.profit_school_share(-2, 2500) $$, -1, 'half a penny of loss rounds away from zero');
select tests.equals($$ select public.profit_school_share(1, 4999) $$, 0, 'under half a penny rounds down');

select tests.login(:recr);
select tests.fails($$ insert into public.profit_agreements (org_id, site_id, starts_month, income_basis, amount_basis, loss_rule)
  select org_a, brookhurst, '2026-09-01', 'received', 'not_applicable', 'zero_school_share' from ids $$, 'row-level security');

select tests.login(:owner);
insert into public.profit_agreements (org_id, site_id, starts_month, income_basis, amount_basis, loss_rule)
  select org_a, brookhurst, '2026-09-01', 'received', 'not_applicable', 'zero_school_share' from ids;
insert into public.profit_rates (org_id, site_id, from_month, school_share_bps)
  select org_a, brookhurst, m, bps from ids, (values ('2026-09-01'::date, 2500), ('2026-11-01'::date, 3333)) r(m, bps);
select tests.fails($$ update public.profit_rates set school_share_bps = 10 $$, 'permission denied');
select tests.fails($$ insert into public.profit_months (org_id, site_id, month, status)
  select org_a, brookhurst, '2026-10-01', 'ready' from ids $$, 'start as a draft');
insert into public.profit_months (org_id, site_id, month) select org_a, brookhurst, m from ids,
  (values ('2026-10-01'::date), ('2026-11-01'::date)) v(m);
alter table ids add column pm_oct uuid, add column pm_nov uuid;
update ids set pm_oct = (select id from public.profit_months where month = '2026-10-01'),
               pm_nov = (select id from public.profit_months where month = '2026-11-01');

select tests.fails($$ select public.mark_profit_ready(pm_nov, true) from ids $$, 'Add the month''s income');
-- November: £1,000.01 income, £500 costs (two categories) → £500.01 × 33.33% = £166.65
insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence, recurring)
  select org_a, pm_nov, k, c, d, a, r from ids, (values
    ('income', 'Income', 'Bookings', 100001, false),
    ('cost', 'Staffing', 'Wages', 40000, true),
    ('cost', 'Staffing', 'Pension', 1000, false),
    ('cost', 'Premises', 'Hall hire', 9000, true)) l(k, c, d, a, r);
select tests.equals($$ select school_share_pence from public.profit_month_totals where month = '2026-11-01' $$, 16665,
  'school share uses the rate for the month');
-- October: a loss, so the school's share is £0 under the zero rule
insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence)
  select org_a, pm_oct, k, c, k, a from ids, (values ('income', 'Income', 10000), ('cost', 'Staffing', 25000)) l(k, c, a);
select tests.equals($$ select school_share_pence from public.profit_month_totals where month = '2026-10-01' $$, 0,
  'a loss gives the school nothing under the zero rule');
update public.profit_agreements set loss_rule = 'share_loss';
select tests.equals($$ select school_share_pence from public.profit_month_totals where month = '2026-10-01' $$, -3750,
  'a loss is shared under the share-loss rule');
update public.profit_agreements set loss_rule = 'zero_school_share';

select tests.fails($$ update public.profit_months set status = 'ready' where month = '2026-11-01' $$, 'Use the buttons');
select tests.fails($$ select public.mark_profit_ready(pm_nov, false) from ids $$, 'Confirm the income');
select public.mark_profit_ready(pm_nov, true) from ids;
select tests.fails($$ insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence)
  select org_a, pm_nov, 'cost', 'Other', 'Late', 1 from ids $$, 'Reopen this month');
select tests.fails($$ delete from public.profit_lines where description = 'Wages' $$, 'Reopen this month');
select tests.fails($$ select public.publish_profit_month(pm_nov) from ids $$, 'Someone else with finance access');

select tests.login(:recr);
select tests.fails($$ select public.publish_profit_month(pm_nov) from ids $$, 'Month not found');
select tests.equals($$ select count(*) from public.profit_month_totals $$, 0, 'no finance, no profit share');

select tests.login(:hr);
select public.publish_profit_month(pm_nov) from ids;
select tests.equals($$ select school_share_pence from public.profit_statements $$, 16665, 'statement records the share');
select tests.equals($$ select count(*) from public.profit_statements s, jsonb_array_elements(s.snapshot->'costs') c where not (c ? 'standing') $$, 0,
  'every cost in a statement says whether it is a fixed (standing) cost');
select tests.equals($$ select jsonb_array_length(snapshot -> 'costs') from public.profit_statements $$, 2,
  'costs are grouped by category unless itemised');
select tests.fails($$ update public.profit_statements set school_share_pence = 1 $$, 'permission denied');
select tests.fails($$ delete from public.profit_statements $$, 'permission denied');
select tests.fails($$ update public.profit_months set school_note = 'x' where month = '2026-11-01' $$, 'Reopen this month');

-- an amendment needs a reason and becomes version 2
select public.reopen_profit_month(pm_nov) from ids;
insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence)
  select org_a, pm_nov, 'income', 'Income', 'Late payment', 999 from ids;
select public.mark_profit_ready(pm_nov, true) from ids;
select tests.login(:owner);
select tests.fails($$ select public.publish_profit_month(pm_nov) from ids $$, 'reason for the revised statement');
select public.publish_profit_month(pm_nov, 'A late payment arrived after the first statement') from ids;
select tests.equals($$ select max(version) from public.profit_statements $$, 2, 'amendments are new versions');
select tests.equals($$ select count(*) from public.profit_statements where superseded_at is null $$, 1, 'one current version');
select tests.equals($$ select school_share_pence from public.profit_statements where version = 2 $$, 16998, 'revised share');

-- recurring costs carry into the next month once
insert into public.profit_months (org_id, site_id, month) select org_a, brookhurst, '2026-12-01' from ids;
select tests.equals($$ select public.copy_recurring_costs((select id from public.profit_months where month = '2026-12-01')) $$, 2,
  'recurring costs copy forward');
select tests.equals($$ select public.copy_recurring_costs((select id from public.profit_months where month = '2026-12-01')) $$, 0,
  'and only once');

-- the school contact
insert into public.school_contacts (org_id, site_id, name, email)
  select org_a, brookhurst, 'Head teacher', 'head@school.test' from ids;
alter table ids add column contact uuid;
update ids set contact = (select id from public.school_contacts);
select tests.fails($$ insert into public.school_contacts (org_id, site_id, name, email, user_id)
  select org_a, brookhurst, 'Sneaky', 'x@school.test', '00000000-0000-0000-0000-00000000000f'::uuid from ids $$, 'Remove the contact');
select tests.fails($$ select public.link_school_login((select id from public.school_contacts), '00000000-0000-0000-0000-00000000000f'::uuid) $$, 'permission denied');

select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.profit_statements $$, 0, 'no statements before the school is linked');
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.link_school_login(contact, :applicant) from ids;
reset role;
set local role authenticated;

select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.profit_statements $$, 2, 'the school sees its published statements');
select tests.equals($$ select count(*) from public.profit_lines $$, 0, 'but not the working figures');
select tests.fails($$ select public.profit_statement_preview((select id from public.profit_months limit 1)) $$, 'Month not found');
select tests.fails($$ select public.profit_statement_preview(pm_oct) from ids $$, 'Month not found');
select tests.fails($$ select * from public.profit_share_report_preview((select brookhurst from ids)) $$, 'Site not found');
select tests.fails($$ select * from public.profit_share_report_costs_preview((select brookhurst from ids)) $$, 'Site not found');
select tests.fails($$ select public.governors_attendance_preview((select brookhurst from ids), 2026) $$, 'Site not found');
select tests.equals($$ select count(*) from public.school_review_months() $$, 0, 'no drafts for the school unless sharing is turned on');
select tests.equals($$ select count(*) where (public.governors_attendance((select brookhurst from ids), 2026)->>'week_count')::int >= 0 $$, 1,
  'a school contact can read attendance for its own published months');
select tests.equals($$ select count(*) from public.profit_share_report $$, 1, 'the report uses only the current version of each statement');
select tests.equals($$ select school_share_to_date_pence from public.profit_share_report $$, 16998, 'and totals the school share for the year so far');
select tests.equals($$ select count(*) from public.profit_share_report_costs where cost_pence is null $$, 0, 'cost categories come from the same statements');
select tests.equals($$ select count(*) from public.profit_months $$, 0, 'or the months');
select tests.equals($$ select count(*) from public.profit_agreements $$, 0, 'or the agreement settings');

select tests.login(:owner);
select tests.fails($$ select public.withdraw_profit_statement((select id from public.profit_statements where version = 2), 'no') $$, 'Say why');
select public.withdraw_profit_statement((select id from public.profit_statements where version = 2), 'Figures were for the wrong site');
select tests.equals($$ select count(*) from public.profit_months where month = '2026-11-01' and status = 'draft' $$, 1,
  'withdrawing the current statement reopens the month');
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.profit_statements $$, 1, 'withdrawn statements disappear for the school');
select tests.equals($$ select count(*) from public.profit_share_report $$, 0, 'and from the report: a superseded version never comes back');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.profit_statements $$, 0, 'other clubs see no statements');
select tests.equals($$ select count(*) from public.profit_share_report $$, 0, 'or any report');
select tests.fails($$ select public.governors_attendance((select brookhurst from ids), 2026) $$, 'Site not found');

-- ------------------------------------- profit share: weekly sales ----
-- The year runs 1 September to 31 August; week 1 starts on the Monday on or before 1 September.
select tests.equals($$ select count(*) where public.profit_year_start(2026) = '2026-08-31' $$, 1, 'week 1 of 2026/27 starts 31 August 2026');
select tests.equals($$ select public.profit_week_no('2026-08-31', '2026-09-01') $$, 1, 'that week is week 1 in September');
select tests.equals($$ select public.profit_week_no('2027-08-30', '2027-08-01') $$, 53, 'the last week of the year is week 53 in August');
select tests.equals($$ select public.profit_week_no('2027-08-30', '2027-09-01') $$, 1, 'and week 1 of the next year in September');

select tests.login(:recr);
select tests.fails($$ select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":100001}]') from ids $$, 'Site not found');
select tests.login(:owner);
select tests.fails($$ select public.save_week_sales(brookhurst, '[{"week_start":"2030-10-01","amount_pence":1}]') from ids $$, 'Monday');
-- w/b 30 Sep 2030: 1 day in September, 4 in October. w/b 30 Dec 2030: shut until 1 Jan, so all of it is January's.
select tests.equals($$ select public.save_week_sales(brookhurst,
  '[{"week_start":"2030-09-30","amount_pence":100001},{"week_start":"2030-12-30","amount_pence":5000}]') from ids $$, 2, 'weekly sales saved');
select tests.equals($$ select l.amount_pence from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where m.month = '2030-09-01' and l.week_start = '2030-09-30' $$, 20000, 'a split week gives September its 1 day of 5');
select tests.equals($$ select l.amount_pence from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where m.month = '2030-10-01' and l.week_start = '2030-09-30' $$, 80001, 'and October the rest, to the penny');
select tests.equals($$ select count(*) from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where l.week_start = '2030-12-30' and m.month = '2031-01-01' and l.amount_pence = 5000 $$, 1,
  'days the club is shut don''t count: the whole week is January''s');
select tests.equals($$ select count(*) from public.profit_week_plan((select brookhurst from ids), 2030) where is_split and week_pence is not null $$, 2,
  'the plan shows both parts of a split week');
select tests.equals($$ select week_no from public.profit_week_plan((select brookhurst from ids), 2030) where week_start = '2030-09-30' and month = '2030-10-01' $$, 6,
  'with its week number');
select tests.fails($$ update public.profit_lines set amount_pence = 1 where week_start is not null $$, 'Weekly sales are changed');
select tests.fails($$ delete from public.profit_lines where week_start is not null $$, 'Weekly sales are changed');
select tests.fails($$ insert into public.profit_week_sales (org_id, site_id, week_start, amount_pence)
  select org_a, brookhurst, '2030-10-07', 1 from ids $$, 'permission denied');
-- finance can set the split themselves
select tests.fails($$ select public.save_week_sales(brookhurst,
  '[{"week_start":"2030-09-30","amount_pence":100001,"first_part_pence":200000}]') from ids $$, 'between £0 and the week');
select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":100001,"first_part_pence":50000}]') from ids;
select tests.equals($$ select l.amount_pence from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where m.month = '2030-10-01' and l.week_start = '2030-09-30' $$, 50001, 'a split set by finance is used as given');
select tests.equals($$ select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":100001}]') from ids $$, 0,
  'pasting the same figure again changes nothing and keeps the split');

-- standing costs: utilities, employer NI and pension on staff wages, corporation tax on what's left
alter table ids add column pm_sep30 uuid;
update ids set pm_sep30 = (select id from public.profit_months where month = '2030-09-01');
select tests.login(:recr);
select tests.fails($$ insert into public.profit_standing_costs (org_id, site_id, label, category, basis, amount_pence, from_month)
  select org_a, brookhurst, 'Utilities', 'Utilities', 'fixed', 10000, '2030-09-01' from ids $$, 'row-level security');
select tests.login(:owner);
insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence)
  select org_a, pm_sep30, 'cost', 'Staffing', 'Wages', 20000 from ids;
insert into public.profit_standing_costs (org_id, site_id, label, category, basis, amount_pence, rate_bps, from_month)
  select org_a, brookhurst, l, c, b, a, r, '2030-09-01' from ids, (values
    ('Utilities', 'Utilities', 'fixed', 10000, null),
    ('Employer NI', 'Employer costs', 'percent_of_staffing', null, 1500),
    ('Employer pension', 'Employer costs', 'percent_of_staffing', null, 300),
    ('Corporation tax', 'Corporation tax', 'percent_of_profit', null, 2500)) v(l, c, b, a, r);
-- income 500.00; wages 200.00 + utilities 100.00 + NI 30.00 + pension 6.00 = 336.00; tax 25% of 164.00 = 41.00
select tests.equals($$ select cost_pence from public.profit_month_totals where id = (select pm_sep30 from ids) $$, 37700,
  'standing costs are added: utilities, NI and pension on wages, then corporation tax on the profit left');
select tests.equals($$ select profit_pence from public.profit_month_totals where id = (select pm_sep30 from ids) $$, 12300,
  'profit share is worked out after them');
select tests.fails($$ delete from public.profit_lines where standing_id is not null $$, 'Standing costs are changed');
select tests.equals($$ select count(*) from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where m.month = '2030-10-01' and l.standing_id is not null $$, 2, 'every draft month from the start month gets them (utilities and tax)');
select tests.equals($$ select count(*) from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where m.month < '2030-09-01' and l.standing_id is not null $$, 0, 'earlier months don''t');
delete from public.profit_lines where description = 'Wages' and month_id = (select pm_sep30 from ids);
select tests.equals($$ select cost_pence from public.profit_month_totals where id = (select pm_sep30 from ids) $$, 20000,
  'they follow the month''s lines: no wages, no NI or pension, and tax on the higher profit');

-- copying a month's own costs into the next month
insert into public.profit_lines (org_id, month_id, kind, category, description, amount_pence)
  select org_a, pm_sep30, 'cost', 'Premises', 'Hall hire', 4000 from ids;
select tests.equals($$ select public.copy_costs_to_next_month(pm_sep30) from ids $$, 1, 'own costs copy to next month, standing costs don''t');
select tests.equals($$ select public.copy_costs_to_next_month(pm_sep30) from ids $$, 0, 'and only once');

-- a month that is ready keeps its income
select public.mark_profit_ready(pm_sep30, true) from ids;
select tests.fails($$ select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":90000}]') from ids $$,
  'September 2030 is ready or published');
select tests.fails($$ select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","remove":true}]') from ids $$,
  'September 2030 is ready or published');
select public.reopen_profit_month(pm_sep30) from ids;
select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","remove":true}]') from ids;
select tests.equals($$ select count(*) from public.profit_lines where week_start = '2030-09-30' $$, 0, 'clearing a week removes its lines');
-- the days a week actually traded decide the split (w/b 30 Sep 2030: Monday is September, the rest October)
select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":60000,"traded_days":[3,4,5]}]') from ids;
select tests.equals($$ select count(*) from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where l.week_start = '2030-09-30' and m.month = '2030-10-01' and l.amount_pence = 60000 $$, 1,
  'a week that only traded Wednesday to Friday belongs wholly to the month those days are in');
select tests.equals($$ select count(*) from public.profit_lines where week_start = '2030-09-30' $$, 1, 'and is not split');
select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":60000,"traded_days":[1,2]}]') from ids;
select tests.equals($$ select l.amount_pence from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where l.week_start = '2030-09-30' and m.month = '2030-09-01' $$, 30000, 'traded Monday and Tuesday: half each');
select tests.fails($$ select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":1,"traded_days":[6]}]') from ids $$,
  'Monday to Friday');
select public.save_week_sales(brookhurst, '[{"week_start":"2030-09-30","amount_pence":60000,"traded_days":null}]') from ids;
select tests.equals($$ select l.amount_pence from public.profit_lines l join public.profit_months m on m.id = l.month_id
  where l.week_start = '2030-09-30' and m.month = '2030-09-01' $$, 12000, 'clearing the days goes back to days open (1 of 5)');

select tests.login(:recr);
select tests.equals($$ select count(*) from public.profit_week_sales $$, 0, 'no finance, no weekly sales');
select tests.equals($$ select count(*) from public.profit_standing_costs $$, 0, 'or standing costs');
select tests.equals($$ select count(*) from public.profit_week_plan((select brookhurst from ids), 2030) $$, 0, 'or week plan');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.profit_week_plan('00000000-0000-0000-0000-000000000000', 2030) $$, 0, 'other clubs see no week plan');
select tests.equals($$ select count(*) from public.profit_week_sales $$, 0, 'or weekly sales');

-- --------------------------------------------------- rota and payroll ----
select tests.login(:recr);
select tests.fails($$ insert into public.session_templates (org_id, site_id, name, weekday, starts_at, ends_at)
  select org_a, brookhurst, 'Breakfast Club', 1, '07:30', '08:45' from ids $$, 'row-level security');

select tests.login(:hr);   -- operations and finance
insert into public.session_templates (org_id, site_id, name, weekday, starts_at, ends_at, staff_needed, runs)
  select org_a, brookhurst, n, 1, s::time, e::time, k, r::public.session_runs from ids,
  (values ('Breakfast Club', '07:30', '08:45', 2, 'term_time'), ('Holiday Club', '09:00', '15:00', 1, 'holidays')) t(n, s, e, k, r);
alter table ids add column bfast uuid;
update ids set bfast = (select id from public.session_templates where name = 'Breakfast Club');
insert into public.session_staff (org_id, template_id, person_id) select org_a, bfast, person from ids;
-- Mondays in February 2031: 3, 10 and 24 are term time (2 breakfast shifts each), 17 is half term (1 holiday shift)
select tests.equals($$ select public.generate_shifts(brookhurst, '2031-02-01', '2031-02-28') from ids $$, 7,
  'shifts are made from templates, following term dates');
select tests.equals($$ select public.generate_shifts(brookhurst, '2031-02-01', '2031-02-28') from ids $$, 0,
  'running it again adds nothing');
select tests.equals($$ select count(*) from public.shifts where person_id = (select person from ids) $$, 3,
  'regular staff are rostered');
select tests.equals($$ select public.generate_shifts(brookhurst, '2030-12-23', '2030-12-31') from ids $$, 0,
  'no shifts in a closure');
select tests.fails($$ select public.generate_shifts(brookhurst, '2031-01-01', '2031-12-31') from ids $$, 'up to 120 days');
select tests.equals($$ select count(*) from public.rota_cover $$, 4, 'open shifts need cover');
select tests.fails($$ insert into public.shifts (org_id, site_id, shift_date, starts_at, ends_at, label, person_id)
  select org_a, brookhurst, '2031-02-03', '08:00', '09:00', 'Extra', person from ids $$, 'already has a shift');
select tests.fails($$ insert into public.shifts (org_id, site_id, shift_date, starts_at, ends_at, label, person_id)
  select org_a, brookhurst, '2031-02-04', '08:00', '09:00', 'Extra', alex from ids $$, 'Only active staff');

-- Sam books 24 February off; once approved, that shift needs cover
select tests.login(:staff, 'aal1');
insert into public.leave_requests (org_id, staff_year_id, starts_on, ends_on)
  select org_a, sam_year, '2031-02-24', '2031-02-24' from ids;
select tests.equals($$ select count(*) from public.shifts $$, 3, 'staff see their own shifts');
select tests.equals($$ select count(*) from public.rota_cover where reason = 'on_leave' $$, 0, 'and nobody''s leave');
select tests.login(:hr);
select public.decide_leave((select id from public.leave_requests where starts_on = '2031-02-24'), true, 'Fine');
select tests.equals($$ select count(*) from public.rota_cover where reason = 'on_leave' $$, 1, 'approved leave shows as cover needed');
select tests.login(:recr);
select tests.equals($$ select count(*) from public.shifts $$, 0, 'no operations access, no rota');

-- Payroll: two November shifts for Sam (pay period 2026-11 runs 26 Oct – 25 Nov)
select tests.login(:hr);
insert into public.shifts (org_id, site_id, shift_date, starts_at, ends_at, label, person_id, break_minutes)
  select org_a, brookhurst, d::date, s::time, e::time, 'Kids Club', person, b from ids,
  (values ('2026-11-10', '16:00', '18:00', 0), ('2026-11-12', '15:00', '18:00', 15), ('2026-11-20', '15:00', '18:00', 0)) v(d, s, e, b);
alter table ids add column sh1 uuid, add column sh2 uuid, add column sh3 uuid;
update ids set sh1 = (select id from public.shifts where shift_date = '2026-11-10'),
               sh2 = (select id from public.shifts where shift_date = '2026-11-12'),
               sh3 = (select id from public.shifts where shift_date = '2026-11-20');

select tests.login(:recr);
select tests.fails($$ select public.confirm_shift_pay(sh1, 120, 0) from ids $$, 'Shift not found');
select tests.login(:hr);
select tests.fails($$ select public.confirm_shift_pay(sh1, 120, 0) from ids $$, 'pay rate first');
select tests.fails($$ insert into public.pay_rates (org_id, person_id, from_date, basis, hourly_pence)
  select org_a, person, '2026-01-01', 'salary', 1250 from ids $$, 'check constraint');
insert into public.pay_rates (org_id, person_id, from_date, basis, hourly_pence)
  select org_a, person, '2026-01-01', 'hourly', 1250 from ids;
select tests.fails($$ update public.pay_rates set hourly_pence = 9999 $$, 'permission denied');
select public.confirm_shift_pay(sh1, 120, 0) from ids;
select tests.equals($$ select amount_pence from public.payroll_entries where shift_id = (select sh1 from ids) $$, 2500,
  '2 hours at £12.50');
select tests.fails($$ select public.confirm_shift_pay(sh2, 180, 0) from ids $$, 'Say why the time differs');
select public.confirm_shift_pay(sh2, 180, 15) from ids;
select tests.equals($$ select amount_pence from public.payroll_entries where shift_id = (select sh2 from ids) $$, 3438,
  '2¾ hours at £12.50, to the nearest penny');
select tests.fails($$ select public.confirm_shift_pay(id, 75, 0) from public.shifts where shift_date = '2031-02-03' and person_id is null limit 1 $$,
  'Only worked shifts');
select tests.fails($$ update public.shifts set ends_at = '19:00' where id = (select sh1 from ids) $$, 'Clear it in payroll');
select tests.fails($$ insert into public.payroll_entries (org_id, shift_id, period, status, reason)
  select org_a, sh3, '2026-11', 'excluded', 'x' from ids $$, 'permission denied');

select tests.fails($$ select public.hand_over_payroll(org_a, '2026-11', repeat('a', 64)) from ids $$, '1 shift still need');
select tests.fails($$ select public.hand_over_payroll(org_a, '2026-12', repeat('a', 64)) from ids $$, 'once it has ended');
select tests.fails($$ select public.exclude_shift_pay(sh3, '') from ids $$, 'Say why');
select public.exclude_shift_pay(sh3, 'Club closed early, paid separately') from ids;
select public.hand_over_payroll(org_a, '2026-11', repeat('a', 64)) from ids;
select tests.equals($$ select holiday_pence from public.payroll_entries where shift_id = (select sh1 from ids) $$, 302,
  'hourly staff get 12.07% holiday pay, rolled up by default');
select tests.equals($$ select total_pence from public.payroll_handovers $$, 6655, 'handover totals confirmed pay and holiday pay');
select tests.fails($$ select public.clear_shift_pay(sh1) from ids $$, 'handed over');
select tests.fails($$ select public.hand_over_payroll(org_a, '2026-11', repeat('a', 64)) from ids $$, 'already been handed over');
select tests.fails($$ select public.reopen_payroll((select id from public.payroll_handovers), 'Missed a shift') $$, 'Only the owner');
select tests.login(:owner);
select public.reopen_payroll((select id from public.payroll_handovers), 'Missed a shift');
select public.clear_shift_pay(sh3) from ids;
select tests.equals($$ select count(*) from public.payroll_lines where decision is null and period = '2026-11' $$, 1,
  'reopened period can be changed');

-- An automatic 7pm confirmation is released when the rota is corrected; a hand-made one is not.
reset role;
select app.auto_confirm_payroll(true);
set local role authenticated;
select tests.login(:hr);
update public.shifts set ends_at = '17:30' where id = (select sh3 from ids);
select tests.equals($$ select count(*) from public.payroll_entries where shift_id = (select sh3 from ids) $$, 0,
  'changing a shift releases its automatic pay confirmation');
select tests.fails($$ update public.shifts set ends_at = '19:00' where id = (select sh1 from ids) $$, 'Clear it in payroll');

select tests.login(:staff, 'aal1');
select tests.equals($$ select count(*) from public.pay_rates $$, 0, 'staff can''t see pay rates');
select tests.equals($$ select count(*) from public.payroll_entries $$, 0, 'or payroll decisions');
select tests.equals($$ select count(*) from public.payroll_lines where basis is not null or amount_pence is not null $$, 0,
  'or pay through the payroll view');
select tests.login(:recr);
select tests.fails($$ insert into public.payroll_requests (org_id, person_id, sent_to)
  select org_a, person, 'payroll@example.test' from ids $$, 'row-level security');
select tests.login(:hr);
insert into public.payroll_requests (org_id, person_id, sent_to) select org_a, person, 'payroll@example.test' from ids;
select tests.fails($$ delete from public.payroll_requests $$, 'permission denied');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.payroll_lines $$, 0, 'other clubs see no payroll');

-- Holiday pay: termly staff build it up and are paid in December, April and August
select tests.equals($$ select count(*) from (values ('2026-10', '2026-12'), ('2027-01', '2027-04'), ('2027-04', '2027-04'),
  ('2027-05', '2027-08'), ('2027-09', '2027-12')) v(p, want) where public.holiday_payout_period(p) <> want $$, 0,
  'termly holiday pay goes to December, April and August');
select tests.login(:recr);
select tests.fails($$ insert into public.holiday_pay_settings (org_id, person_id, method)
  select org_a, person, 'termly' from ids $$, 'row-level security');
select tests.login(:hr);
select public.confirm_shift_pay(sh3, 180, 0) from ids;
select tests.equals($$ select count(*) from public.payroll_entries where shift_id = (select sh3 from ids) and holiday_period = '2026-11' $$,
  1, 'rolled up until the method changes');
insert into public.holiday_pay_settings (org_id, person_id, method) select org_a, person, 'termly' from ids;
select tests.equals($$ select holiday_pence from public.payroll_entries where shift_id = (select sh3 from ids) and holiday_period = '2026-12' $$,
  453, 'termly holiday pay is frozen on the shift and paid in December');
select tests.equals($$ select holiday_pence from public.holiday_pay_lines where period = '2026-12' $$, 1170,
  'switching to termly moves the open period''s holiday pay to December too');
select tests.fails($$ update public.payroll_entries set holiday_pence = 0 $$, 'permission denied');
select tests.login(:staff, 'aal1');
select tests.equals($$ select sum(holiday_pence) from public.my_holiday_pay() $$, 1170, 'staff see their own holiday pay');
select tests.equals($$ select count(*) from public.holiday_pay_lines $$, 0, 'but not the finance view');
select tests.equals($$ select count(*) from public.holiday_pay_settings $$, 0, 'or holiday pay settings');
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.my_holiday_pay() $$, 0, 'nobody else''s holiday pay');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.holiday_pay_lines $$, 0, 'other clubs see no holiday pay');

-- Leave year in one step: last year's working pattern, allowance pro rata again
select tests.login(:recr);
select tests.fails($$ select public.start_leave_year(org_a, '2031-09-01', 28, 5) from ids $$, 'Only an HR manager');
select tests.login(:hr);
select public.start_leave_year(org_a, '2031-09-01', 30, 5) from ids;
select tests.equals($$ select (allowance_days * 10)::int from public.staff_leave_years s join public.leave_years y on y.id = s.leave_year_id
  where y.starts_on = '2031-09-01' and s.term_time_only and s.working_days = '{1,2,3}' $$, 180,
  'new year copies working days and term time; allowance pro rata (30 × 3 ÷ 5)');
select tests.equals($$ select public.copy_leave_allowances(id) from public.leave_years where starts_on = '2031-09-01' $$, 0,
  'copying again adds nobody twice');
select tests.login(:outsider);
select tests.fails($$ select public.copy_leave_allowances(ly) from ids $$, 'Leave year not found');

-- --------------------------------------------------- OnsideID ----
select tests.login(:hr);
update public.checks set status = 'verified', checked_on = '2026-01-10',
  reference = case when type = 'dbs' then '0012 3456 7890' else reference end
  where person_id = (select person from ids) and type in ('identity', 'right_to_work', 'dbs');
select tests.equals($$ select count(*) from public.checks where person_id = (select person from ids)
  and type in ('identity', 'right_to_work', 'dbs') and status = 'verified' $$, 3, 'setup: start checks verified');

-- staff photo: HR only, and only inside the person's own folder
select tests.login(:recr);
select tests.fails($$ update public.people set photo_path = org_id::text || '/' || id::text || '/x'
  where id = (select person from ids) $$, 'Only an HR manager');
select tests.login(:hr);
update public.people set photo_path = org_id::text || '/' || id::text || '/photo1' where id = (select person from ids);
select tests.fails($$ update public.people set photo_path = 'somewhere/else' where id = (select person from ids) $$, 'check constraint');

-- the member of staff's own ID
select tests.login(:staff, 'aal1');
select tests.equals($$ select count(*) from public.my_onside_id() where cleared and first_name = 'Sam' $$, 1,
  'staff see their own live ID, cleared');
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.my_onside_id() $$, 0, 'applicants have no ID card');

-- schools and passcodes
select tests.login(:recr);
select tests.fails($$ select public.add_id_check_school(org_a, 'Coten End Primary') from ids $$, 'Only an HR manager');
select tests.login(:hr);
create temp table school_code as select public.add_id_check_school(org_a, 'Coten End Primary') as code from ids;
grant select on school_code to anon;
select tests.equals($$ select count(*) from school_code where code ~ '^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$' $$, 1,
  'passcodes are ten clear characters');
select tests.equals($$ select count(*) from public.id_check_schools s, school_code c
  where s.passcode_hash like '$2%' and position(replace(c.code, '-', '') in s.passcode_hash) = 0 $$, 1,
  'only a bcrypt hash of the passcode is kept');
select tests.fails($$ select public.add_id_check_school(org_a, 'coten end primary') from ids $$, 'already on the list');
select tests.fails($$ update public.id_check_schools set enabled = true $$, 'permission denied');
select tests.fails($$ delete from public.id_check_schools $$, 'permission denied');
select tests.login(:recr);
select tests.equals($$ select count(*) from public.id_check_schools $$, 0, 'recruiters can''t see school passcodes');

-- the school check, signed out
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select tests.fails($$ select * from public.id_checks $$, 'permission denied');
select tests.fails($$ select * from public.id_check_schools $$, 'permission denied');
select tests.equals($$ select ((public.check_staff_id('club-a', 'WRONG-CODE1', '001234567890', repeat('a', 64)) ->> 'result') = 'bad_passcode')::int $$,
  1, 'a wrong passcode shows nothing');
select tests.equals($$ select ((public.check_staff_id('no-such-club', code, '001234567890', repeat('a', 64)) ->> 'result') = 'bad_passcode')::int from school_code $$,
  1, 'an unknown club looks the same as a wrong passcode');
select tests.equals($$ select ((public.check_staff_id('club-a', lower(code), '0012-3456-7890', repeat('a', 64)) ->> 'cleared') = 'true')::int from school_code $$,
  1, 'the right passcode and DBS number show a cleared member of staff');
select tests.equals($$ select ((public.check_staff_id('club-a', code, '001234567890', repeat('a', 64)) - 'checked_at' - 'photo_path')::text
  ~ 'reference|email|phone|date_of_birth|address')::int from school_code $$, 0, 'the school sees no contact or DBS details');
select tests.equals($$ select ((public.check_staff_id('club-a', code, '999999999999', repeat('a', 64)) ->> 'result') = 'no_match')::int from school_code $$,
  1, 'an unknown DBS number finds no one');
select tests.equals($$ select ((public.check_staff_id('club-b', code, '001234567890', repeat('a', 64)) ->> 'result') = 'bad_passcode')::int from school_code $$,
  1, 'a passcode only works for its own club');
select tests.fails($$ select public.check_staff_id('club-a', 'x', 'y', 'not-a-hash') $$, 'Invalid request');
-- throttled: ten failed tries from one device in fifteen minutes
select tests.equals($$ select count(*) from generate_series(1, 9) n
  where public.check_staff_id('club-a', 'WRONG-CODE1', '1', repeat('b', 64)) ->> 'result' = 'bad_passcode' $$, 9, 'wrong tries count');
select tests.equals($$ select ((public.check_staff_id('club-a', 'WRONG-CODE1', '001234567890', repeat('b', 64)) ->> 'result') = 'bad_passcode')::int $$,
  1, 'still a wrong-passcode device');
select tests.equals($$ select ((public.check_staff_id('club-a', code, '001234567890', repeat('b', 64)) ->> 'result') = 'too_many')::int from school_code $$,
  1, 'too many tries locks the device out, even with the right passcode');
reset role;
set local role authenticated;

-- a member of staff who isn't cleared shows as not cleared
select tests.login(:hr);
update public.checks set status = 'needs_action' where type = 'right_to_work' and person_id = (select person from ids);
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select tests.equals($$ select ((public.check_staff_id('club-a', code, '001234567890', repeat('c', 64)) ->> 'cleared') = 'false')::int from school_code $$,
  1, 'a lapsed check shows as not cleared straight away');
reset role;
set local role authenticated;

-- a switched-off school can't check; HR sees the log
select tests.login(:hr);
select public.set_id_check_school_enabled(id, false) from public.id_check_schools;
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select tests.equals($$ select ((public.check_staff_id('club-a', code, '001234567890', repeat('d', 64)) ->> 'result') = 'bad_passcode')::int from school_code $$,
  1, 'a switched-off school can''t check');
reset role;
set local role authenticated;
select tests.login(:hr);
select tests.equals($$ select (count(*) > 10)::int from public.id_checks $$, 1, 'HR sees every search in the log');
select tests.fails($$ delete from public.id_checks $$, 'permission denied');
select tests.login(:recr);
select tests.equals($$ select count(*) from public.id_checks $$, 0, 'recruiters can''t see the log');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.id_checks where org_id = (select org_a from ids) $$, 0, 'other clubs can''t see the log');

-- ------------------------------------------------- Central record ----
select tests.login(:hr);
update public.checks set status = 'verified', checked_on = '2026-02-01', method = 'Passport'
  where person_id = (select person from ids) and type = 'identity';
insert into public.person_details (person_id, org_id, date_of_birth, home_address)
  select person, org_a, '1990-05-01', '1 Test Street' from ids
  on conflict (person_id) do update set date_of_birth = excluded.date_of_birth, home_address = excluded.home_address;
select tests.equals($$ select count(*) from public.central_record
  where person_id = (select person from ids) and identity_evidence = 'Passport'
    and identity_checked_by = 'hr@club-a.test' and home_address = '1 Test Street'
    and date_of_birth = '1990-05-01' and prohibition_status is not null $$, 1,
  'HR see address, date of birth, evidence and who verified each check');
select tests.login(:recr);
select tests.equals($$ select count(*) from public.central_record $$, 0, 'recruiters can''t see the central record');
select tests.equals($$ select count(*) from public.checks c join ids on c.person_id = ids.person
  where app.checker_email(c.verified_by, c.org_id) is not null $$, 0, 'recruiters can''t look up who verified a check');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.central_record $$, 0, 'other clubs can''t see the central record');
select tests.equals(format($$ select count(*) from (select app.checker_email(%L::uuid, %L::uuid) e) x where e is not null $$,
  :hr, (select org_a from ids)), 0, 'other clubs can''t look up a club''s checkers');


-- ------------------------------------------- Central record reports ----
select tests.login(:recr);
select tests.fails($$ select public.log_central_record_export(org_a, 'ofsted', null, 'report', 1) from ids $$, 'Only an HR manager');
select tests.login(:hr);
select public.log_central_record_export(org_a, 'ofsted', null, 'report', 3) from ids;
select tests.equals($$ select count(*) from public.central_record_exports where purpose = 'ofsted' and exported_by = auth.uid() $$, 1,
  'HR producing the record is logged');
select tests.fails($$ delete from public.central_record_exports $$, 'permission denied');
select tests.fails($$ select public.log_central_record_export(org_a, 'the press', null, 'report', 1) from ids $$, 'check constraint');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.central_record_exports $$, 0, 'other clubs can''t see who shared the record');

-- ---------------------------------------------------------------------------
-- Sign-in by emailed one-time code (staff role only)
-- ---------------------------------------------------------------------------
-- A session started by an emailed one-time code: aal1, with "otp" in the amr claim.
reset role;
create function tests.login_code(p_user uuid, p_age_seconds bigint default 0, p_method text default 'otp') returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1',
      'amr', json_build_array(json_build_object('method', p_method, 'timestamp', extract(epoch from now())::bigint - p_age_seconds)))::text, true);
end $$;

reset role;
set local role authenticated;
select tests.login(:owner);
update public.memberships set can_finance = true, can_operations = true where user_id in (:staff, :hr);

select tests.login_code(:staff);
select tests.equals($$ select count(*) from ids where app.is_finance(org_a) $$, 1, 'staff with finance access can use an emailed code');
select tests.equals($$ select count(*) from ids where app.is_operations(org_a) $$, 1, 'staff with operations access can use an emailed code');
select tests.equals($$ select count(*) from ids where app.is_hr(org_a) or app.is_recruiter(org_a) or app.is_owner(org_a) $$, 0, 'a code never gives an admin role');
select tests.equals($$ select count(*) from ids where app.recent_mfa() $$, 0, 'a code never opens the vault');

select tests.login_code(:staff, 8 * 86400);
select tests.equals($$ select count(*) from ids where app.is_finance(org_a) or app.is_operations(org_a) $$, 0, 'a code older than seven days no longer counts');
select tests.login_code(:staff, 0, 'password');
select tests.equals($$ select count(*) from ids where app.is_finance(org_a) or app.is_operations(org_a) $$, 0, 'a password on its own opens no finance or operations access');
select tests.login(:staff, 'aal1');
select tests.equals($$ select count(*) from ids where app.is_finance(org_a) or app.is_operations(org_a) $$, 0, 'a session with no sign-in method recorded opens nothing');

select tests.login_code(:hr);
select tests.equals($$ select count(*) from ids where app.is_finance(org_a) or app.is_operations(org_a) or app.is_hr(org_a) $$, 0, 'HR needs the authenticator even with a code');
select tests.login_code(:owner);
select tests.equals($$ select count(*) from ids where app.is_finance(org_a) or app.is_operations(org_a) or app.is_owner(org_a) $$, 0, 'the owner needs the authenticator even with a code');
select tests.login(:hr);
select tests.equals($$ select count(*) from ids where app.is_finance(org_a) and app.is_operations(org_a) $$, 1, 'two-step sessions keep their finance and operations access');
select tests.fails($$ select public.team_sign_in_method('staff@club-a.test') $$, 'permission denied');

reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select tests.equals($$ select count(*) from ids where public.team_sign_in_method('Staff@club-a.test ') = 'code' $$, 1, 'staff emails sign in by code');
select tests.equals($$ select count(*) from ids where public.team_sign_in_method('hr@club-a.test') = 'authenticator' $$, 1, 'HR emails are never sent a code');
select tests.equals($$ select count(*) from ids where public.team_sign_in_method('owner@club-a.test') = 'authenticator' $$, 1, 'owner emails are never sent a code');
select tests.equals($$ select count(*) from ids where public.team_sign_in_method('alex@applicant.test') is null $$, 1, 'applicant emails are not team emails for sign-in');
reset role;

-- ---------------------------------------------------------------------------
-- Applicants sending their own files, HR's accept / send back, and the journey
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select tests.login(:applicant, 'aal1');
insert into public.documents (org_id, person_id, kind, storage_path, file_name, mime_type, size_bytes, sha256, from_applicant, review_status)
  select org_a, alex, 'cv', org_a || '/' || alex || '/cv-1', 'cv.pdf', 'application/pdf', 10, repeat('1', 64), false, null from ids;
insert into public.documents (org_id, person_id, kind, storage_path, file_name, mime_type, size_bytes, sha256)
  select org_a, alex, 'identity', org_a || '/' || alex || '/id-1', 'passport.jpg', 'image/jpeg', 10, repeat('2', 64) from ids;
select tests.equals($$ select count(*) from public.documents where from_applicant and review_status = 'waiting' and uploaded_by = auth.uid() $$, 2,
  'an applicant''s own uploads always start as waiting, whatever they send');
select tests.fails($$ insert into public.documents (org_id, person_id, kind, storage_path, file_name, mime_type, size_bytes, sha256)
  select org_a, alex, 'dbs', org_a || '/' || alex || '/dbs-1', 'dbs.pdf', 'application/pdf', 10, repeat('3', 64) from ids $$, 'add this document');
select tests.fails($$ insert into public.documents (org_id, person_id, kind, storage_path, file_name, mime_type, size_bytes, sha256)
  select org_a, person, 'cv', org_a || '/' || person || '/cv-x', 'cv.pdf', 'application/pdf', 10, repeat('4', 64) from ids $$, 'add this document');
select tests.fails($$ select public.review_applicant_file(id, 'accepted') from public.documents limit 1 $$, 'File not found');
update public.documents set review_status = 'accepted';
select tests.equals($$ select count(*) from public.documents where review_status = 'waiting' $$, 2, 'applicants can''t accept their own files');
delete from public.documents;
select tests.equals($$ select count(*) from public.documents $$, 2, 'applicants can''t remove a file once sent');
select tests.equals($$ select count(*) from ids, public.recruitment_journey(org_a) $$, 0, 'applicants can''t read the recruitment journey');
select tests.equals($$ select count(*) from public.applicant_nudges $$, 0, 'applicants can''t see reminders');

select tests.login(:outsider);
select tests.equals($$ select count(*) from public.documents where from_applicant $$, 0, 'other clubs can''t see an applicant''s files');
select tests.equals($$ select count(*) from ids, public.recruitment_journey(org_a) $$, 0, 'other clubs can''t read the journey');

select tests.login(:recr);
select tests.equals($$ select count(*) from public.documents where from_applicant $$, 1, 'recruiters see the CV but not the ID file');
select public.review_applicant_file(id, 'accepted') from public.documents where from_applicant and kind::text = 'cv';
select tests.equals($$ select count(*) from public.documents where from_applicant and review_status = 'accepted' and reviewed_by = auth.uid() $$, 1,
  'a recruiter can accept a CV');
select tests.equals($$ select count(*) from ids, public.recruitment_journey(org_a) j where j.files_accepted = 1 and j.files_waiting = 1 $$, 1,
  'the journey counts files without showing them');
insert into public.applicant_nudges (org_id, application_id) select org_a, application from ids;
select tests.equals($$ select count(*) from public.applicant_nudges where sent_by = auth.uid() $$, 1, 'recruiters can record a reminder');
-- No delete policy: row level security leaves a delete with nothing to remove.
delete from public.applicant_nudges;
select tests.equals($$ select count(*) from public.applicant_nudges where sent_by = auth.uid() $$, 1, 'a reminder can''t be deleted');

select tests.login(:hr);
select tests.fails($$ select public.review_applicant_file(id, 'returned') from public.documents where from_applicant and kind = 'identity' $$, 'Say what you need');
select public.review_applicant_file(id, 'returned', 'Too dark, please retake it') from public.documents where from_applicant and kind = 'identity';
select tests.equals($$ select count(*) from public.documents where from_applicant and review_status = 'returned' $$, 1, 'HR can send an ID file back with a note');
insert into public.documents (org_id, person_id, kind, storage_path, file_name, mime_type, size_bytes, sha256, from_applicant, review_status)
  select org_a, alex, 'qualification', org_a || '/' || alex || '/hr-1', 'fa.pdf', 'application/pdf', 10, repeat('5', 64), true, 'accepted' from ids;
select tests.equals($$ select count(*) from public.documents where storage_path like '%/hr-1' and not from_applicant and review_status is null $$, 1,
  'a staff upload is never marked as the applicant''s');

select tests.login(:staff, 'aal1');
select tests.fails($$ insert into public.applicant_nudges (org_id, application_id) select org_a, application from ids $$, 'row-level security');
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.documents where review_status = 'returned' and review_note is not null $$, 1,
  'the applicant sees why a file was sent back');
reset role;

-- ---------------------------------------------------------------------------
-- Training set-up requests (the email to whoever enrols new starters on the training portal)
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select tests.login(:hr);
select tests.equals($$ with u as (update public.organisations set training_contact_email = 'x@club-a.test' returning 1) select count(*) from u $$, 0,
  'only the owner can set the training contact');
select tests.login(:owner);
update public.organisations set training_contact_name = 'Training Lead', training_contact_email = 'training@club-a.test' where id = (select org_a from ids);
select tests.fails($$ update public.organisations set training_contact_email = 'not an email' where id = (select org_a from ids) $$, 'violates check constraint');
select tests.login(:recr);
insert into public.training_requests (org_id, application_id, sent_to) select org_a, application, 'training@club-a.test' from ids;
select tests.equals($$ select count(*) from public.training_requests where sent_by = auth.uid() $$, 1, 'recruiters can record a training request');
-- No update or delete policy: row level security leaves both with nothing to change.
update public.training_requests set sent_to = 'other@club-a.test';
delete from public.training_requests;
select tests.equals($$ select count(*) from public.training_requests where sent_to = 'training@club-a.test' $$, 1, 'a training request can''t be changed or deleted');
select tests.login(:staff, 'aal1');
select tests.equals($$ select count(*) from public.training_requests $$, 0, 'staff can''t see training requests');
select tests.fails($$ insert into public.training_requests (org_id, application_id, sent_to) select org_a, application, 'x@club-a.test' from ids $$, 'row-level security');
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.training_requests $$, 0, 'applicants can''t see training requests');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.training_requests $$, 0, 'other clubs can''t see training requests');
reset role;

-- ---------------------------------------------------------------------------
-- Daily recruitment update: the data behind it is for the server only
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select tests.login(:owner);
select tests.fails($$ select * from public.recruitment_digest() $$, 'permission denied');
select tests.fails($$ select * from app.journey((select org_a from ids)) $$, 'permission denied');
select tests.login(:recr);
select tests.equals($$ select count(*) from ids, public.recruitment_journey(org_a) $$, (select count(*) from public.applications where outcome in ('active', 'hired')),
  'recruiters still read the journey through its guarded function');
select tests.login(:outsider);
select tests.equals($$ select count(*) from ids, public.recruitment_journey(org_a) $$, 0, 'other clubs still can''t read the journey');
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select tests.equals($$ select count(*) from public.recruitment_digest() d where 'hr@club-a.test' = any(d.recipients) and not ('owner@club-a.test' = any(d.recipients)) $$,
  (select count(*) from public.applications a join ids on a.org_id = ids.org_a where a.outcome = 'active'),
  'the update goes to HR and recruiters, not the owner, when a club has them');
reset role;

-- ---------------------------------------------------------------------------
-- login_exists(): server only
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select tests.login(:owner);
select tests.fails($$ select public.login_exists('owner@club-a.test') $$, 'permission denied');
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select tests.equals($$ select count(*) from ids where public.login_exists(' Alex@Applicant.test ') $$, 1, 'an invited applicant has a login');
select tests.equals($$ select count(*) from ids where public.login_exists('nobody@nowhere.test') $$, 0, 'an unknown address has no login');
reset role;

-- ---------------------------------------------------------------------------
-- Staff check their own details (detail_checks, my_details, confirm_my_details)
-- ---------------------------------------------------------------------------
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000010', 'sky@staff.test');
\set sky '''00000000-0000-0000-0000-000000000010''::uuid'
set local role authenticated;
select tests.login(:hr);
insert into public.people (org_id, first_name, last_name, email, phone, status)
  select org_a, 'Sky', 'Staff', 'sky@staff.test', '07000 000001', 'active' from ids;
alter table ids add column sky uuid;
update ids set sky = (select id from public.people where email = 'sky@staff.test');
insert into public.person_details (person_id, org_id, home_address, contract_type) select sky, org_a, '1 Old Road', 'Hourly' from ids;
reset role;
set local role service_role;
select public.link_person_login(sky, :sky) from ids;
reset role;
set local role authenticated;

-- Only HR can record invitations, and only for their own club's staff.
select tests.login(:recr);
select tests.fails($$ select public.record_details_invites(org_a, array[sky]) from ids $$, 'Only an HR manager or owner');
select tests.login(:outsider);
select tests.fails($$ select public.record_details_invites(org_a, array[sky]) from ids $$, 'Only an HR manager or owner');
select tests.login(:hr);
select tests.equals($$ select public.record_details_invites(org_a, array[sky, alex]) from ids $$, 1, 'HR records an invitation for staff, not for applicants');
select tests.equals($$ select public.record_details_invites(org_a, array[sky]) from ids $$, 1, 'HR can invite again');
select tests.equals($$ select invites from public.detail_checks, ids where person_id = sky and invited_at is not null and confirmed_at is null $$, 2, 'each invitation is counted');
-- Nobody writes the table directly, HR included.
select tests.fails($$ update public.detail_checks set confirmed_at = now() $$, 'permission denied');
select tests.fails($$ insert into public.detail_checks (person_id, org_id) select alex, org_a from ids $$, 'permission denied');
select tests.fails($$ delete from public.detail_checks $$, 'permission denied');

-- The member of staff: reads and confirms only their own details.
select tests.login(:sky, 'aal1');
select tests.equals($$ select count(*) from public.my_details() where first_name = 'Sky' and home_address = '1 Old Road' and confirmed_at is null $$, 1, 'staff see their own details');
select tests.equals($$ select count(*) from public.person_details $$, 0, 'staff still can''t read person_details directly');
select tests.equals($$ select count(*) from public.detail_checks $$, 1, 'staff see only their own details check');
select tests.fails($$ update public.detail_checks set confirmed_at = now() $$, 'permission denied');
select tests.fails($$ select public.confirm_my_details(person, '07000 000009', '2000-01-01', '9 Other Road', 'Someone') from ids $$, 'only confirm your own');
select tests.fails($$ select public.confirm_my_details(sky, '07000 000002', '2000-01-01', '  ', 'Mum, 07000 000003') from ids $$, 'Please fill in');
select tests.fails($$ select public.confirm_my_details(sky, '07000 000002', '2030-01-01', '2 New Road', 'Mum, 07000 000003') from ids $$, 'date of birth');
select public.confirm_my_details(sky, ' 07000 000002 ', '2004-05-06', '2 New Road, Warwick', 'Mum, 07000 000003') from ids;
select tests.equals($$ select count(*) from public.my_details() where phone = '07000 000002' and date_of_birth = '2004-05-06'
  and home_address = '2 New Road, Warwick' and emergency_contact = 'Mum, 07000 000003' and confirmed_at is not null $$, 1, 'staff can correct and confirm their details');
update public.people set first_name = 'Other', email = 'other@staff.test' where id = (select sky from ids);
select tests.equals($$ select count(*) from public.my_details() where first_name = 'Sky' and email = 'sky@staff.test' $$, 1, 'staff can''t change their name or email');

select tests.login(:hr);
select tests.equals($$ select count(*) from public.person_details d, ids where d.person_id = sky and d.contract_type = 'Hourly' and d.home_address = '2 New Road, Warwick' $$, 1,
  'HR sees the correction, and HR-only fields are left alone');
select tests.equals($$ select count(*) from public.detail_checks c, ids where c.person_id = sky and c.confirmed_at is not null and c.invites = 2 $$, 1, 'HR sees who has confirmed');
select tests.equals($$ select count(*) from public.my_details() $$, 0, 'my_details is only ever your own');

-- Applicants and other clubs get nothing.
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.my_details() $$, 0, 'applicants have no staff details to confirm');
select tests.fails($$ select public.confirm_my_details(alex, '07000 000004', '2000-01-01', '3 Road', 'Dad') from ids $$, 'only confirm your own');
select tests.equals($$ select count(*) from public.detail_checks $$, 0, 'applicants can''t see anyone''s details check');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.detail_checks $$, 0, 'other clubs can''t see details checks');

-- ---------------------------------------------------------------------------
-- Staff observations (staff_observations, my_observations and its two save functions)
-- ---------------------------------------------------------------------------
-- Only HR plans one, and only for their own club.
select tests.login(:recr);
select tests.fails($$ insert into public.staff_observations (org_id, person_id, context) select org_a, sky, 'schools' from ids $$, 'row-level security');
select tests.login(:outsider);
select tests.fails($$ insert into public.staff_observations (org_id, person_id, context) select org_a, sky, 'schools' from ids $$, 'row-level security');
select tests.login(:hr);
insert into public.staff_observations (org_id, person_id, context, planned_for) select org_a, sky, 'schools', current_date from ids;
alter table ids add column obs uuid;
update ids set obs = (select id from public.staff_observations where person_id = (select sky from ids));
select tests.equals($$ select count(*) from public.staff_observations where status = 'planned' and recorded_by = auth.uid() $$, 1, 'HR plans an observation');
-- HR can't write the member of staff's side, the status or who shared it.
select tests.fails($$ update public.staff_observations set self_note = 'written by HR' $$, 'permission denied');
select tests.fails($$ update public.staff_observations set reply_well = 'written by HR', read_at = now() $$, 'permission denied');
select tests.fails($$ update public.staff_observations set status = 'shared' $$, 'permission denied');
select tests.fails($$ insert into public.staff_observations (org_id, person_id, context, status) select org_a, sky, 'schools', 'shared' from ids $$, 'permission denied');
select tests.fails($$ select public.share_staff_observation(obs) from ids $$, 'date of the observation');
update public.staff_observations set observed_on = current_date, observer = 'Hattie HR', overall = 'on_track', went_well = 'Calm voice',
  ratings = '{"safety": {"score": 4, "seen": ["Headcounts"], "note": ""}, "prof": {"score": "ns", "seen": [], "note": ""}}'::jsonb;

-- Nobody else reads the table: recruiters, other clubs, applicants, or the member of staff directly.
select tests.login(:recr);
select tests.equals($$ select count(*) from public.staff_observations $$, 0, 'recruiters cannot read staff observations');
select tests.fails($$ select public.share_staff_observation(obs) from ids $$, 'Only an HR manager or owner');
select tests.login(:outsider);
select tests.equals($$ select count(*) from public.staff_observations $$, 0, 'another club cannot read staff observations');
select tests.login(:applicant, 'aal1');
select tests.equals($$ select count(*) from public.staff_observations $$, 0, 'applicants cannot read staff observations');
select tests.equals($$ select count(*) from public.my_observations() $$, 0, 'my_observations is only ever your own');
select tests.fails($$ select public.save_my_self_assessment(obs, array['voice'], 'plan', null) from ids $$, 'only fill in your own');
select tests.fails($$ select public.save_my_observation_reply(obs, 'Mine', null, true, true) from ids $$, 'only reply to your own');

-- The member of staff: self-assessment first, and nothing of the observer's side until it is shared.
select tests.login(:sky, 'aal1');
select tests.equals($$ select count(*) from public.staff_observations $$, 0, 'staff cannot read the table directly');
select tests.equals($$ select count(*) from public.my_observations() where status = 'planned' and observed_on is null and observer is null
  and ratings is null and overall is null and went_well is null $$, 1, 'the observer''s side is hidden until it is shared');
select tests.fails($$ select public.save_my_self_assessment(obs, array['a', 'b', 'c', 'd'], null, null) from ids $$, 'up to three');
select tests.fails($$ select public.save_my_self_assessment(obs, array['Not A Key!'], null, null) from ids $$, 'aren’t valid');
select tests.fails($$ select public.save_my_observation_reply(obs, 'Too soon', null, true, false) from ids $$, 'hasn’t been shared');
select tests.fails($$ select public.share_staff_observation(obs) from ids $$, 'Only an HR manager or owner');
select public.save_my_self_assessment(obs, array['voice', 'active'], 'subject', ' I talk for too long ') from ids;
select tests.equals($$ select count(*) from public.my_observations() where self_strengths = array['voice', 'active'] and self_improve = 'subject'
  and self_note = 'I talk for too long' and self_at is not null $$, 1, 'staff save their own self-assessment');

-- HR shares it: the member of staff now sees it, and the observer's side is locked.
select tests.login(:hr);
select tests.equals($$ select count(*) from public.staff_observations where self_improve = 'subject' $$, 1, 'HR sees the self-assessment');
select public.share_staff_observation(obs) from ids;
select tests.fails($$ select public.share_staff_observation(obs) from ids $$, 'already been shared');
update public.staff_observations set went_well = 'Changed after sharing';
select tests.equals($$ select count(*) from public.staff_observations where went_well = 'Calm voice' and status = 'shared' and shared_by = auth.uid() $$, 1,
  'a shared observation can no longer be changed by HR');
delete from public.staff_observations;
select tests.equals($$ select count(*) from public.staff_observations $$, 1, 'a shared observation can''t be removed');

select tests.login(:sky, 'aal1');
select tests.equals($$ select count(*) from public.my_observations() where status = 'shared' and observer = 'Hattie HR' and overall = 'on_track'
  and ratings -> 'safety' ->> 'score' = '4' $$, 1, 'staff see a shared observation');
select tests.fails($$ select public.save_my_self_assessment(obs, array['voice'], null, null) from ids $$, 'self-assessment is closed');
select public.save_my_observation_reply(obs, ' Kept my voice calm ', 'Shorter explanations', true, false) from ids;
select tests.equals($$ select count(*) from public.my_observations() where reply_well = 'Kept my voice calm' and reply_help = 'Shorter explanations'
  and read_at is not null and discussed_at is null $$, 1, 'staff reply to a shared observation');
select public.save_my_observation_reply(obs, 'Kept my voice calm', null, false, true) from ids;
select tests.equals($$ select count(*) from public.my_observations() where read_at is not null and discussed_at is not null and reply_help is null $$, 1,
  'read and talked-through ticks stay once given');
select tests.login(:hr);
select tests.equals($$ select count(*) from public.staff_observations where reply_well = 'Kept my voice calm' and read_at is not null $$, 1, 'HR sees the reply');
-- The pre-employment scorecard stays HR only, whatever happens here.
select tests.login(:sky, 'aal1');
select tests.equals($$ select count(*) from public.practical_observations $$, 0, 'staff still cannot read pre-employment observations');
-- Someone who has left can no longer read or confirm.
select tests.login(:hr);
update public.people set status = 'left' where id = (select sky from ids);
select tests.login(:sky, 'aal1');
select tests.equals($$ select count(*) from public.my_details() $$, 0, 'leavers have no details to confirm');
select tests.fails($$ select public.confirm_my_details(sky, '07000 000002', '2004-05-06', '2 New Road', 'Mum') from ids $$, 'only confirm your own');
select tests.equals($$ select count(*) from public.my_observations() $$, 0, 'leavers no longer see their observations');
select tests.fails($$ select public.save_my_observation_reply(obs, 'After leaving', null, true, true) from ids $$, 'only reply to your own');
reset role;

-- ---------------------------------------------------------------------------
-- Fast access rules: each list function must agree with the one-at-a-time function it stands in
-- for, for every club, person and site, whoever is signed in and however they signed in.
-- ---------------------------------------------------------------------------
reset role;
create function tests.lists_disagree() returns bigint
language sql security definer as $$
  select
    (select count(*) from public.organisations o where
          app.is_owner(o.id)      is distinct from (o.id = any (app.owner_orgs()))
       or app.is_hr(o.id)         is distinct from (o.id = any (app.hr_orgs()))
       or app.is_recruiter(o.id)  is distinct from (o.id = any (app.recruiter_orgs()))
       or app.is_finance(o.id)    is distinct from (o.id = any (app.finance_orgs()))
       or app.is_operations(o.id) is distinct from (o.id = any (app.operations_orgs()))
       or app.is_member(o.id)     is distinct from (o.id = any (app.member_orgs()))
       or app.is_staff_of(o.id)   is distinct from (o.id = any (app.staff_orgs())))
  + (select count(*) from public.people p where app.is_self(p.id) is distinct from (p.id = any (app.my_people())))
  + (select count(*) from public.school_contacts c where app.is_school_contact(c.site_id) is distinct from (c.site_id = any (app.my_school_sites())));
$$;
grant execute on function tests.lists_disagree() to authenticated;
set local role authenticated;
select tests.login(:owner);
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: owner');
select tests.equals($$ select count(*) from ids where org_a = any (app.owner_orgs()) and org_a = any (app.finance_orgs()) $$, 1, 'the owner is in their own lists');
select tests.login(:owner, 'aal1');
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: owner without two-step');
select tests.equals($$ select coalesce(cardinality(app.owner_orgs()), 0) + coalesce(cardinality(app.hr_orgs()), 0) + coalesce(cardinality(app.finance_orgs()), 0) $$, 0, 'no two-step, no admin clubs in any list');
select tests.login(:hr);
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: HR manager');
select tests.equals($$ select count(*) from ids where org_a = any (app.hr_orgs()) and not org_a = any (app.owner_orgs()) $$, 1, 'HR is in the HR list, not the owner list');
select tests.login(:recr);
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: recruiter');
select tests.equals($$ select count(*) from ids where org_a = any (app.recruiter_orgs()) and not org_a = any (app.hr_orgs()) $$, 1, 'a recruiter is in the recruiter list, not the HR list');
select tests.login(:staff);
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: staff');
select tests.login_code(:staff);
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: staff signed in by code');
select tests.login_code(:staff, 8 * 86400);
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: staff with an old code');
select tests.login(:applicant, 'aal1');
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: applicant');
select tests.equals($$ select cardinality(app.member_orgs()) + cardinality(app.recruiter_orgs()) $$, 0, 'an applicant is in no club list');
select tests.login(:outsider);
select tests.equals($$ select tests.lists_disagree() $$, 0, 'list functions agree: another club''s owner');
select tests.equals($$ select count(*) from ids where org_a = any (app.member_orgs()) $$, 0, 'another club''s owner is not in club A''s lists');
reset role;
set local role anon;
select tests.fails($$ select app.recruiter_orgs() $$, 'permission denied');
reset role;

-- ---------------------------------------------------------------------------
-- delete_candidate(): owner only, applicants only
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
select tests.login(:owner);
insert into public.people (org_id, first_name, last_name, email)
  select org_a, 'Dee', 'Lete', 'dee.lete@example.test' from ids;
insert into public.people (org_id, first_name, last_name, email, status)
  select org_a, 'Stan', 'Staff', 'stan.staff@example.test', 'active' from ids;
select tests.login(:hr);
select tests.fails($$ select public.delete_candidate((select id from public.people where email = 'dee.lete@example.test')) $$, 'Only an owner');
select tests.login(:recr);
select tests.fails($$ select public.delete_candidate((select id from public.people where email = 'dee.lete@example.test')) $$, 'Only an owner');
select tests.login(:owner, 'aal1');
select tests.fails($$ select public.delete_candidate((select id from public.people where email = 'dee.lete@example.test')) $$, 'Only an owner');
select tests.login(:owner);
select tests.fails($$ select public.delete_candidate((select id from public.people where email = 'stan.staff@example.test')) $$, 'have not started');
select tests.equals($$ select count(*) from public.people where email in ('dee.lete@example.test', 'stan.staff@example.test') $$, 2, 'nothing was deleted by the refused attempts');
select public.delete_candidate((select id from public.people where email = 'dee.lete@example.test'));
select tests.equals($$ select count(*) from public.people where email = 'dee.lete@example.test' $$, 0, 'the owner can delete a candidate');
select tests.equals($$ select count(*) from public.checks c where not exists (select 1 from public.people p where p.id = c.person_id) $$, 0, 'their checks go with them');
select tests.equals($$ select count(*) from public.people where email = 'stan.staff@example.test' $$, 1, 'staff are left alone');
reset role;

-- ---------------------------------------------------------------------------
-- Rota "email the school": server-only DBS details, HR-set contact, function-only log
-- ---------------------------------------------------------------------------
set local role authenticated;
select tests.login(:owner);
select tests.fails($$ select * from public.staff_change_notice(gen_random_uuid()) $$, 'Shift not found');
select tests.fails($$ select * from public.staff_change_notice_details(gen_random_uuid()) $$, 'permission denied');
select tests.fails($$ insert into public.staff_change_notices (org_id, site_id, shift_id, person_id, shift_date, sent_to)
  select org_id, site_id, id, person_id, shift_date, 'x@example.test' from public.shifts limit 1 $$, 'permission denied');
select tests.login(:outsider);
select tests.fails($$ select public.record_staff_change_notice(gen_random_uuid()) $$, 'Shift not found');
reset role;

\o
\echo 'All security tests passed.'
rollback;
