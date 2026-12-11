# Onside Hub — notes for Claude Code

Safeguarding HR system for children’s coaching and wraparound clubs. Multi-club. Holds DBS,
identity and right-to-work records, so security comes before convenience.
Read README.md (structure, conventions) and SECURITY.md (model, rules) before changing anything.

## Commands

- `npm run dev` — run the app (needs `npm run db:start` first)
- `npm run typecheck && npm run lint` — must pass
- `npm run test:db` — database security tests; must pass after any migration change
- `npm run test:unit` — unit tests (Node test runner, `*.test.ts` next to the code)
- `npm run db:reset` — rebuild local DB from migrations

## Non-negotiable rules

- Access control is enforced by Postgres row level security and triggers in `supabase/migrations/`.
  Never weaken a policy or trigger to make a feature work; add a new, tested rule instead.
- Policies must not call a function per row. Ask once per query and compare with the list:
  `org_id = any ((select app.recruiter_orgs())::uuid[])` (also `owner_orgs`, `hr_orgs`, `finance_orgs`, `operations_orgs`,
  `member_orgs`, `staff_orgs`, `my_people`, `my_school_sites`), and write `(select auth.uid())`, never a bare `auth.uid()`.
  `app.is_hr(org)` and friends are for database functions that ask about one club. Each list function repeats the
  condition of its one-at-a-time twin: change both together (`security.test.sql` asserts they agree).
- Any schema change is a NEW migration file (`supabase/migrations/<timestamp>_<name>.sql`). Don’t edit
  migrations that have been deployed.
- Every new table: `org_id`, composite FK `(org_id, parent_id)`, `enable row level security`,
  policies using `app.is_owner/is_hr/is_recruiter/has_role`, `audit.record()` trigger,
  and assertions in `supabase/tests/security.test.sql`.
- Data access only through `createClient()` from `src/lib/supabase/server.ts`.
  `src/lib/supabase/admin.ts` bypasses RLS: invitations, two-step resets, Zinc, applicant sign-in, team code sign-in, the daily recruitment update, the weekly file backup and the OnsideID
  school-check photo only (see its comment).
- Zinc: results are written only via `apply_zinc_update()` after re-fetching from Zinc; never set a
  check to verified automatically from a Zinc result.
- Server actions: `parseForm(zodSchema, form)` → `requireMember(slug, roles)` → query using
  `club.id` from the membership → `backWith(...)`. Never take `org_id` from the form.
  Redirect paths come from `pathFrom(form, …)`, never from raw form values.
- Pages are server components; start with `requireMember`. No client data fetching.
- One stylesheet: `src/app/globals.css`. Reuse its classes; no inline styles (strict CSP);
  no new CSS files. Keep the Onside brand (charcoal, red rule, logo, Roboto;
  headings and buttons use `var(--display)`, Roboto semi-condensed at weight 650 (loaded as "Roboto Condensed" 600 from `public/fonts/roboto-display-650.woff`), normal capitalisation). Module colours come from
  `src/lib/themes.ts` and the `.t-*` classes: use `var(--accent)` etc., never hard-code a module's colour.
- Wording for enum values lives in `src/lib/labels.ts`. UK English, plain language.
- Starting work needs the checks in `app.start_check()` (ID, right to work, DBS; barred list counts once DBS is
  verified) and two courses from `app.start_training_missing()`: KCSIE completed in the last 12 months, and allergies
  and anaphylaxis in date — the owner's decision. Passport "not required" marks don't waive them for starting. Its
  matching must stay the same as `src/lib/compliance.ts`. The training rule is for new starters only: it is not part
  of `app.is_cleared()`. Recruitment steps, references and declarations are tracked, not blocking.
- Recruitment is shown as five stages (application, interview, vetting, training, contract): `src/lib/hire-stages.ts`. It is display only.
  References, vetting, training and the contract are read from the references, checks, certificates and signed documents; the other stored steps are no longer shown.
- Keep `labels.ts` `mandatoryChecks` / `restrictedDocuments` in sync with
  `app.mandatory_check()` / `app.restricted_document()`.
- Applicant portal (`src/app/apply`): use `requireApplicant()`; applicants are aal1 users with no
  membership, limited by `app.is_self()`. Team sign-in: owner, HR manager and recruiter use
  password + authenticator and are never sent a sign-in link or code. Members with the staff role only sign in by
  emailed one-time code (`src/lib/team-login.ts`, `team_sign_in_method()`); the database accepts it through
  `app.trusted_session()`. Keep `CODE_DAYS` in `src/lib/auth.ts` and `app.code_verified()` at 7.
- Applicant uploads: applicants may send only the kinds in `app.applicant_document()` (CV, identity, right to work,
  qualification; keep `src/lib/applicant-files.ts` in sync) and never a DBS certificate. The database marks them
  (`from_applicant`, `review_status`); only `review_applicant_file()` changes a review, and accepting a file never
  verifies a check. Applicants get no read or delete on the storage bucket.
- Applicant referees: candidates add, change and remove their own referees in the portal only through `save_my_referee()` /
  `remove_my_referee()` and read them through `my_referees()` (never the reference itself). Only draft referees can change;
  once HR sends a request it is locked. They still get no direct access to `referee_requests`.
- References verify themselves: `submit_reference()` marks a returned reference verified straight away when `app.reference_clean()`
  finds nothing to look into (no safeguarding concern, no disciplinary action, would employ again, no skill rated poor; a missing
  answer is never clean). Anything else stays "received" for an HR manager or owner — the owner's decision. Keep `app.reference_clean()`
  the same as `referenceFlags()` in `src/lib/reference-questions.ts`. Signed-in users can never use the automatic route.
  The safeguarding declaration is no longer asked for or shown (handled outside the hub); its table and rules stay, unused.
- Practical observation scorecard (`practical_observations`, `src/lib/observation.ts`): HR and owner only (RLS `hr_orgs`);
  never shown to recruiters, the candidate or a school. Ratings are green/amber/red with notes; tracked, not blocking.
- Staff observations (`staff_observations`, `src/lib/staff-observation.ts`): ongoing observations of current staff, shared with them
  as a two-way exercise, and separate from the HR-only pre-employment scorecard above (which stays hidden after they join). HR and the
  owner plan and fill them in (`people/[personId]/observations`); column grants keep HR off the member of staff's answers and the status.
  Staff never read the table: `my_observations()` returns only their own and blanks the observer's side until `share_staff_observation()`
  has run; they write only through `save_my_self_assessment()` (before sharing) and `save_my_observation_reply()` (after). Sharing locks
  the observer's side. Scores are 1 to 4 or "not seen" and nothing has to be scored: never make a standard a blocker. The PDF is drawn
  from the stored answers each time (`staff-observation-pdf.ts`). Keep the HR form tablet-friendly and the portal pages phone-first.
- Training set-up email: accepting an application form emails the club's training contact
  (`organisations.training_contact_*`, owner-set) via `src/lib/training-request.ts`, with only the candidate's
  name, email and role; each send is recorded in `training_requests`. It must never block the accept.
- Daily recruitment update: `vercel.json` calls `/api/cron/recruitment-digest` on weekday mornings with `CRON_SECRET`.
  It reads only `recruitment_digest()` (service role only: names, dates, counts) and emails HR managers and
  recruiters. Never add form, file, reference or check contents to it, and never log who it was sent to.
- Contracts/e-signatures: never edit `document_templates` content or `signature_requests` rows; only the
  database functions `send_document`, `sign_document`, `decline_document` and `void_document` change them.
- Franchise: pages use `requireFinance()`. Fees are calculated only in the `msf_lines` view; never compute or
  store a fee in the app. Keep `src/lib/sales-import.ts` covered by its tests when changing it.
- Pulse and rota pages use `requireOperations()`; payroll and profit share use `requireFinance()`.
- Money is whole pence (`bigint`/integers) everywhere. Pay, profit share and Pulse totals are worked out in the
  database (`payroll_lines`, `confirm_shift_pay`, `profit_month_totals`, `weekly_report_totals`); never
  calculate or store them in the app. `src/lib/rota.ts` `payPeriod` must match `public.pay_period`.
- Rota corrections after 7pm: changing a shift releases its AUTOMATIC pay confirmation (no `decided_by`, no reason) while the
  period isn't handed over (`app.release_auto_pay()` from `app.guard_shift()`); the next automatic run re-confirms it.
  Hand-made decisions and handed-over periods stay locked.
- Holiday pay (12.07% for hourly staff: rolled up, or paid termly in the Dec/Apr/Aug periods) is frozen on
  `payroll_entries` by `app.entry_holiday_pay()` and read from `holiday_pay_lines` / `my_holiday_pay()`; never
  calculate it in the app. Salaried staff book leave and are paid as usual.
- Profit share weekly sales are written only by `save_week_sales()`; the split of a week between months
  (`profit_week_plan`), the income lines it makes and standing-cost lines (`app.sync_standing_costs`) are worked
  out in the database. `src/lib/profit-weeks.ts` `yearStart` must match `public.profit_year_start`.
- Profit share statements and payroll entries/handovers are written only by their database functions; don't
  add table write grants for them.
- School contacts use the Onside portal (`requireApplicant()`). They see published statements, and, only when the site's
  agreement has `share_drafts` on (the owner's decision), unpublished months for review through `school_review_months()` and
  `profit_statement_preview()`. Every screen showing one must say it is a draft that is not confirmed. Their row level
  security is unchanged: no direct read of months, lines or agreements.
- Profit share report (charts for governors): reads only `profit_share_report` / `profit_share_report_costs`, which use current,
  unwithdrawn published statements and work out year-to-date totals. Never chart working figures or total them in the app.
  Its attendance section reads `governors_attendance()` (Pulse counts for weeks in published months; no names). Finance's
  previews (`profit_statement_preview`, `profit_share_report_preview`, `governors_attendance_preview`) answer finance, and the
  school only while `share_drafts` is on.
- Staff details check: staff read and confirm their own details only through `my_details()` and `confirm_my_details()`
  (phone, date of birth, address, emergency contact; never name, email or HR-only fields). `person_details` stays HR only and
  `detail_checks` is written only by those functions and `record_details_invites()` (HR). Invitations go through
  `src/lib/staff-invite.ts`: team members are sent to the hub's own sign-in, never a link. Keep the portal page phone-first
  (16px fields, no sticky bar over the form).
- Rota "email the school": after a swap the rota asks, and only a yes sends (`notifySchool`, `src/lib/staff-change-notice.ts`).
  The site's contact (`sites.staff_contact_*`) is set on the rota's Schools page (`rota/schools`, not Sites, so it isn't mixed up with
  profit share's school contacts) by HR or the owner only (`app.guard_site_contact()`). Rota managers never
  read a DBS number: `staff_change_notice()` says only whether it is ready, the number comes from `staff_change_notice_details()`
  (server role only) straight into the email, and `record_staff_change_notice()` is the only writer of `staff_change_notices`.
  Never send unless the DBS check is verified with a number and date, and never show or log the number.
  "Send me a test" on that page (`sendStaffChangeSample`) emails the signed-in HR or owner made-up details only: it must never read a real record.
- File backup: `/api/cron/files-backup` (weekly, `CRON_SECRET`) copies new files from the storage buckets into the private
  `files-backup` bucket, which has no policies (server role only). Never add a policy to it, never delete from it, never log file names.
- Never log or print personal data. Never commit `.env*` files.
- OnsideID: "cleared" is `app.is_cleared()` and must match `app.start_check()` (the three checks; not the start training). The school check
  (`src/app/check/[club]`) goes only through `check_staff_id()`; never show a school more than it returns.
  Staff photos are served through our own routes (`src/lib/photos.ts`), never by Supabase links (CSP).
- Saved evidence lives in one place: the person's secure documents (the vault) on their profile. Zinc evidence is saved once
  (`saveZincReport` refuses a second copy) and reference PDFs open only from there (`people/[personId]/references/[referenceId]`,
  HR + recent code, `log_reference_open()` first). A reference PDF is drawn from the stored answers each time, never kept as a file.
  Don't add download routes for either outside the vault.
- The vault: restricted documents need a recent authenticator code (`app.recent_mfa()`, `VAULT_MINUTES` in
  `src/lib/auth.ts`; keep both at 10). Open documents only through the documents route, which calls
  `log_document_open()` first.
