-- Faster access rules.
--
-- Every row level security policy asked "may this user see this club's rows?" by calling a function
-- (app.is_recruiter(org_id) and friends) once for EVERY ROW a query touched. Each call looks up the
-- user's membership, so a page reading a thousand checks or shifts spent most of its time repeating
-- the same question. Pages got slower as the tables grew.
--
-- Now each policy asks once per query instead: "which clubs may this user act in?" comes back as a
-- list (app.recruiter_orgs() and friends, wrapped in a sub-select so Postgres evaluates it a single
-- time) and each row is compared with that list. Who can see and change what is exactly the same:
-- every list function repeats the condition of the function it stands in for, and
-- supabase/tests/security.test.sql asserts the two always agree.
--
-- The one-at-a-time functions (app.is_hr(org) etc.) stay, unchanged, for the database functions,
-- views and storage policies that ask about a single club.
--
-- KEEP IN STEP: if app.has_role, app.is_finance, app.is_operations, app.is_member, app.is_self,
-- app.is_staff_of or app.is_school_contact ever change, change the matching list function too.

-- Clubs where the user holds one of these roles (same condition as app.has_role).
create or replace function app.role_orgs(p_roles public.org_role[])
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(m.org_id), '{}'::uuid[])
  from public.memberships m
  where m.user_id = auth.uid()
    and m.role = any (p_roles)
    and (m.role = 'staff' or app.mfa_verified());
$$;

create or replace function app.owner_orgs() returns uuid[] language sql stable set search_path = ''
as $$ select app.role_orgs(array['owner']::public.org_role[]); $$;
create or replace function app.hr_orgs() returns uuid[] language sql stable set search_path = ''
as $$ select app.role_orgs(array['owner','hr_manager']::public.org_role[]); $$;
create or replace function app.recruiter_orgs() returns uuid[] language sql stable set search_path = ''
as $$ select app.role_orgs(array['owner','hr_manager','recruiter']::public.org_role[]); $$;

-- Same condition as app.is_finance.
create or replace function app.finance_orgs()
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(m.org_id), '{}'::uuid[])
  from public.memberships m
  where m.user_id = auth.uid()
    and (m.role = 'owner' or m.can_finance)
    and app.trusted_session(m.role);
$$;

-- Same condition as app.is_operations.
create or replace function app.operations_orgs()
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(m.org_id), '{}'::uuid[])
  from public.memberships m
  where m.user_id = auth.uid()
    and (m.role = 'owner' or m.can_operations)
    and app.trusted_session(m.role);
$$;

-- Same condition as app.is_member.
create or replace function app.member_orgs()
returns uuid[] language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(m.org_id), '{}'::uuid[]) from public.memberships m where m.user_id = auth.uid(); $$;

-- The user's own person records (same condition as app.is_self).
create or replace function app.my_people()
returns uuid[] language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(p.id), '{}'::uuid[]) from public.people p where p.user_id = auth.uid(); $$;

-- Clubs the user has a person record in (same condition as app.is_staff_of).
create or replace function app.staff_orgs()
returns uuid[] language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(distinct p.org_id), '{}'::uuid[]) from public.people p where p.user_id = auth.uid(); $$;

-- Sites the user is a school contact for (same condition as app.is_school_contact).
create or replace function app.my_school_sites()
returns uuid[] language sql stable security definer set search_path = ''
as $$ select coalesce(array_agg(c.site_id), '{}'::uuid[]) from public.school_contacts c where c.user_id = auth.uid(); $$;

revoke all on function app.role_orgs(public.org_role[]), app.owner_orgs(), app.hr_orgs(), app.recruiter_orgs(),
  app.finance_orgs(), app.operations_orgs(), app.member_orgs(), app.my_people(), app.staff_orgs(), app.my_school_sites()
  from public, anon;
grant execute on function app.role_orgs(public.org_role[]), app.owner_orgs(), app.hr_orgs(), app.recruiter_orgs(),
  app.finance_orgs(), app.operations_orgs(), app.member_orgs(), app.my_people(), app.staff_orgs(), app.my_school_sites()
  to authenticated;

-- The policies, rewritten mechanically: app.is_x(col) became col = any ((select app.x_orgs())::uuid[]),
-- and auth.uid() / app.recent_mfa() are wrapped in a sub-select so they are also worked out once.
alter policy nudges_insert on public.applicant_nudges
  with check (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) AND (sent_by = (SELECT auth.uid()))));
alter policy nudges_read on public.applicant_nudges
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy forms_insert on public.application_forms
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy forms_read on public.application_forms
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy forms_update on public.application_forms
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))))
  with check (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy tasks_read on public.application_tasks
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy tasks_update on public.application_tasks
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy applications_delete on public.applications
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy applications_insert on public.applications
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy applications_read on public.applications
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy applications_update on public.applications
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy bank_holidays_read on public.bank_holidays
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.staff_orgs())::uuid[]))));
alter policy bank_holidays_write on public.bank_holidays
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy central_record_exports_hr_read on public.central_record_exports
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy checks_read on public.checks
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (EXISTS ( SELECT 1
   FROM people p
  WHERE ((p.id = checks.person_id) AND (p.user_id = (SELECT auth.uid())))))));
alter policy checks_update on public.checks
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy detail_checks_read on public.detail_checks
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy document_opens_hr_read on public.document_opens
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy templates_hr_insert on public.document_templates
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy templates_hr_read on public.document_templates
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy templates_hr_update on public.document_templates
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy documents_delete on public.documents
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy documents_insert on public.documents
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy documents_read on public.documents
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) AND (NOT app.restricted_document(kind)))));
alter policy documents_read_self on public.documents
  using ((from_applicant AND (uploaded_by = (SELECT auth.uid())) AND (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy documents_vault_delete on public.documents
  using (((NOT app.restricted_document(kind)) OR (SELECT app.recent_mfa())));
alter policy franchise_rates_finance on public.franchise_rates
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy franchise_settings_finance on public.franchise_settings
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy franchises_finance on public.franchises
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy holiday_pay_settings_finance on public.holiday_pay_settings
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy id_check_schools_hr_read on public.id_check_schools
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy id_checks_hr_read on public.id_checks
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy closures_read on public.leave_closures
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.staff_orgs())::uuid[]))));
alter policy closures_write on public.leave_closures
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy leave_requests_insert on public.leave_requests
  with check (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (EXISTS ( SELECT 1
   FROM staff_leave_years s
  WHERE ((s.id = leave_requests.staff_year_id) AND (s.org_id = leave_requests.org_id) AND (s.person_id = ANY ((SELECT app.my_people())::uuid[])))))));
alter policy leave_requests_read on public.leave_requests
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy leave_years_read on public.leave_years
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.staff_orgs())::uuid[]))));
alter policy leave_years_write on public.leave_years
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy membership_delete on public.memberships
  using ((org_id = ANY ((SELECT app.owner_orgs())::uuid[])));
alter policy membership_insert on public.memberships
  with check ((org_id = ANY ((SELECT app.owner_orgs())::uuid[])));
alter policy membership_read on public.memberships
  using (((user_id = (SELECT auth.uid())) OR (org_id = ANY ((SELECT app.owner_orgs())::uuid[]))));
alter policy membership_update on public.memberships
  using ((org_id = ANY ((SELECT app.owner_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.owner_orgs())::uuid[])));
alter policy org_read on public.organisations
  using ((EXISTS ( SELECT 1
   FROM memberships m
  WHERE ((m.org_id = organisations.id) AND (m.user_id = (SELECT auth.uid()))))));
alter policy org_update on public.organisations
  using ((id = ANY ((SELECT app.owner_orgs())::uuid[])))
  with check ((id = ANY ((SELECT app.owner_orgs())::uuid[])));
alter policy passport_exemptions_delete on public.passport_exemptions
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy passport_exemptions_insert on public.passport_exemptions
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy passport_exemptions_read on public.passport_exemptions
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy pay_rates_finance on public.pay_rates
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy payroll_entries_finance on public.payroll_entries
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy payroll_handovers_finance on public.payroll_handovers
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy payroll_requests_finance on public.payroll_requests
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy payroll_requests_send on public.payroll_requests
  with check (((org_id = ANY ((SELECT app.finance_orgs())::uuid[])) AND (sent_by = (SELECT auth.uid()))));
alter policy payroll_settings_finance on public.payroll_settings
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy people_delete on public.people
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy people_insert on public.people
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy people_operations_read on public.people
  using ((((org_id = ANY ((SELECT app.operations_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.finance_orgs())::uuid[]))) AND (status <> 'applicant'::person_status)));
alter policy people_read on public.people
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (user_id = (SELECT auth.uid()))));
alter policy people_update on public.people
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy person_details_hr on public.person_details
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy profit_agreements_finance on public.profit_agreements
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy profit_lines_finance on public.profit_lines
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy profit_months_finance on public.profit_months
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy profit_rates_finance on public.profit_rates
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy profit_standing_costs_finance on public.profit_standing_costs
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy profit_statements_read on public.profit_statements
  using (((org_id = ANY ((SELECT app.finance_orgs())::uuid[])) OR ((withdrawn_at IS NULL) AND (site_id = ANY ((SELECT app.my_school_sites())::uuid[])))));
alter policy profit_week_sales_finance on public.profit_week_sales
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy qualifications_delete on public.qualifications
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy qualifications_insert on public.qualifications
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy qualifications_read on public.qualifications
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) OR (EXISTS ( SELECT 1
   FROM people p
  WHERE ((p.id = qualifications.person_id) AND (p.user_id = (SELECT auth.uid())))))));
alter policy qualifications_update on public.qualifications
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy refs_delete on public.referee_requests
  using (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) AND (status = 'draft'::reference_status)));
alter policy refs_insert on public.referee_requests
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy refs_read on public.referee_requests
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy refs_update on public.referee_requests
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy decl_all on public.safeguarding_declarations
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy decl_self_read on public.safeguarding_declarations
  using ((EXISTS ( SELECT 1
   FROM applications a
  WHERE ((a.id = safeguarding_declarations.application_id) AND (a.person_id = ANY ((SELECT app.my_people())::uuid[]))))));
alter policy sales_lines_read on public.sales_lines
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy sales_months_read on public.sales_months
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy school_contacts_finance on public.school_contacts
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy school_contacts_self on public.school_contacts
  using ((user_id = (SELECT auth.uid())));
alter policy school_holidays_read on public.school_holidays
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.staff_orgs())::uuid[]))));
alter policy school_holidays_write on public.school_holidays
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy screening_delete on public.screening_requests
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) AND (provider_request_id IS NULL)));
alter policy screening_insert on public.screening_requests
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy screening_read on public.screening_requests
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy session_staff_ops on public.session_staff
  using ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])));
alter policy session_templates_ops on public.session_templates
  using ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])));
alter policy setting_rates_finance on public.setting_rates
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy shifts_finance_read on public.shifts
  using ((org_id = ANY ((SELECT app.finance_orgs())::uuid[])));
alter policy shifts_ops on public.shifts
  using ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])));
alter policy shifts_own on public.shifts
  using (((status = 'planned'::text) AND (NOT is_draft) AND (person_id IS NOT NULL) AND (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy signatures_read on public.signature_requests
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy sites_read on public.sites
  using (((org_id = ANY ((SELECT app.member_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.staff_orgs())::uuid[]))));
alter policy sites_update on public.sites
  using (((org_id = ANY ((SELECT app.operations_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.finance_orgs())::uuid[]))))
  with check (((org_id = ANY ((SELECT app.operations_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.finance_orgs())::uuid[]))));
alter policy sites_write on public.sites
  with check (((org_id = ANY ((SELECT app.operations_orgs())::uuid[])) OR (org_id = ANY ((SELECT app.finance_orgs())::uuid[]))));
alter policy staff_years_read on public.staff_leave_years
  using (((org_id = ANY ((SELECT app.hr_orgs())::uuid[])) OR (person_id = ANY ((SELECT app.my_people())::uuid[]))));
alter policy staff_years_write on public.staff_leave_years
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
alter policy training_requests_insert on public.training_requests
  with check (((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])) AND (sent_by = (SELECT auth.uid()))));
alter policy training_requests_read on public.training_requests
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy vacancies_all on public.vacancies
  using ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.recruiter_orgs())::uuid[])));
alter policy weekly_reports_ops on public.weekly_reports
  using ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])))
  with check ((org_id = ANY ((SELECT app.operations_orgs())::uuid[])));
alter policy zinc_connection_read on public.zinc_connections
  using ((org_id = ANY ((SELECT app.hr_orgs())::uuid[])));
