# Onside Hub v2

The Onside team workspace, rebuilt for security and maintainability. It covers every v1
module: people and safer recruitment, the applicant and staff portal, contracts and e-signatures,
annual leave, Pulse, the rota, payroll, school profit share and franchises. What's left is in the
[roadmap](#roadmap).

- **Stack:** Next.js 16 (App Router, server components and server actions) · Supabase
  (Postgres, Auth with two-step sign-in, Storage) · Vercel · TypeScript · Zod
- **Multi-club:** every record belongs to a club (`organisations`). One login can belong to
  several clubs with a different role in each, plus two optional extras the owner gives out under
  Team & access: *finance access* (payroll, profit share, franchises) and *operations access* (Pulse, rota).
  Owners always have both.
- **Security lives in the database.** Row level security and triggers enforce who can see and
  change what, so a bug in a page can’t leak or corrupt records. Read [SECURITY.md](SECURITY.md).

## Getting started

Requirements: Node 22+, Docker (for local Supabase), the [Supabase CLI](https://supabase.com/docs/guides/local-development).

```bash
npm install
npm run db:start             # starts local Supabase and applies supabase/migrations
cp .env.example .env.local   # fill in values printed by `supabase status`
npm run dev                  # http://localhost:3000
```

**First owner:** sign-ups are switched off. Open Supabase Studio (http://127.0.0.1:54323) →
Authentication → *Invite user*, open the email in Mailpit (http://127.0.0.1:54324), choose a
password, set up the authenticator app, then create the club on the home page.

## Applicant portal

Applicants complete their own application form online at `/apply`.

1. **Invite (recruiter):** on an application, *Send application form*. Onside Hub creates the applicant’s
   sign-in (email only, no password), links it to their person record and Supabase emails them a one-time link.
2. **Fill in (applicant):** personal details, availability, full employment/education history, qualifications,
   two referees and a supporting statement. They can save and come back. Submitting checks it’s complete,
   including that any **gap of 3 months or more is explained**.
3. **Review (staff):** read the answers, then *Accept* (ticks “Review the completed application” and adds their
   referees as draft reference requests) or *Send back for changes* with a note the applicant sees.

Rules: applicants see only their own records and never the recruitment steps, references, checks detail or
documents; staff can’t edit an applicant’s answers; team members are never sent emailed sign-in links (they keep
password + authenticator). Code: `src/app/apply/`, `src/lib/application-form.ts`, `src/lib/applicant-login.ts`,
`supabase/migrations/*_applicant_portal.sql`.

## Contracts, policies and e-signatures

HR sends contracts and policies from a person’s record; the person signs in the Onside portal (`/apply`).

1. **Templates (HR):** *Contracts & policies*. Contracts are text with `{{placeholders}}`; *Add Onside’s hourly and
   salaried contracts* loads the wording from v1 (`src/lib/starter-templates.ts`). Policies can be text or an
   uploaded PDF. Templates are never edited: saving changes creates a new version.
2. **Send (HR):** on a person’s record, choose a document, fill in the fields (name, club and date fill in
   automatically) and link it to their application. The **database** fills in the template, stores the exact text
   and its SHA-256 fingerprint, and writes the statement each signer agrees to. The person is emailed a link.
3. **Sign (employee):** they read it, tick the statement and type their full name exactly as it is on their record.
   Their IP address and browser are recorded. They can decline with a reason instead.
4. **Countersign (HR):** contracts then need an HR manager or owner (not the same person) to sign for the club.
5. **Done:** a signed contract ticks *Employee signature on the employment contract*; once every policy sent for
   an application is signed, *Candidate signatures on the required policies* is ticked. Anyone can print or save
   a signed copy as PDF from their browser.

Code: `src/app/[club]/documents/`, `src/app/[club]/people/agreement-actions.ts`, `src/app/apply/sign/`,
`supabase/migrations/*_contracts_signatures.sql`. Have contract wording checked by your employment adviser.

## Staff details check

HR: *People → Details check* (`/[club]/people/details-check`). Staff: the Onside portal (`/apply/details`).

- **Invite (HR):** one press emails every current member of staff not yet invited an Onside-branded invitation with a
  one-time button to their details page; another reminds those invited more than a day ago. Each person can also be
  invited on their own. The page shows who has confirmed, who is waiting and who has no email address.
- **Confirm (staff):** they see their name, email and role (set by HR) and check their mobile number, date of birth,
  home address and emergency contact, correct anything wrong and confirm. Corrections apply straight away.

Code: `src/app/[club]/people/details-check/`, `src/app/apply/details/`, `src/lib/staff-invite.ts`,
`src/lib/details-check.ts`, `supabase/migrations/*_staff_details_check.sql`.

## Staff observations

HR: a person's record → *Observations* (`/[club]/people/[personId]/observations`). Staff: the Onside portal (`/apply/observations`).

1. **Plan (HR):** choose a PE lesson or a wraparound session. The member of staff is emailed and asked for a short
   self-assessment: up to three strengths, the one thing they most want to get better at, and anything to look out for.
2. **Observe (HR, on a tablet):** eight standards, each scored 1 to 4 or *Not seen* by tapping a circle, with tick buttons
   for what was seen and an optional note. Nothing has to be scored. The PE standards follow the DfE Teachers' Standards and
   the national curriculum for PE. Until it is shared, the member of staff sees none of it.
3. **Share and reply:** sharing emails them, shows them the observation and locks the observer's side. They add what they
   thought went well and what they'd like help with, and tick that they've read it and talked it through. Either side can save
   it as a branded PDF.

The pre-employment practical observation on an application is separate and stays private to HR.
Code: `src/app/[club]/people/observation-actions.ts`, `src/app/[club]/people/[personId]/observations/`, `src/app/apply/observations/`,
`src/lib/staff-observation.ts`, `src/lib/staff-observation-pdf.ts`, `supabase/migrations/*_staff_observations.sql`.

## Annual leave

HR: *Annual leave* (`/[club]/leave`). Staff: the Onside portal (`/apply/leave`).

- **Leave year settings:** create the year (e.g. from 1 September) with the full-time allowance (e.g. 28 days for a
  5-day week); add club closures (optionally taken from everyone’s allowance), school holidays, and bank holidays
  (*Import from GOV.UK* pulls them from https://www.gov.uk/bank-holidays.json).
- **Staff allowances:** pick the days each person works. Leave the allowance blank for pro rata
  (full-time days × working days ÷ full-time week), or type one. Mark term-time staff, add any carry-over.
- **Requests:** staff request dates; only their working days count, never bank holidays or closures. Term-time
  staff’s requests outside school holidays are flagged. HR approves or declines; the database refuses an approval
  that would overspend the balance, and nobody can decide their own leave. Staff can withdraw a pending request or
  ask to cancel approved future leave. HR can record leave directly and cancel approved leave.

Code: `src/app/[club]/leave/`, `src/app/apply/leave/`, `supabase/migrations/*_annual_leave.sql`.
Not yet: email alerts for new requests and decisions, and the link to the rota (cover for people on leave).

## Franchises and management service fees (MSF)

For the owner and anyone the owner gives *finance access* (Team & access). Nobody else, HR included, can see it.

- **Franchises and settings** (`/[club]/franchise/directory`): each franchise has an MSF rate with history
  (a new rate applies from a chosen month; past statements never change) and a contact email for statements.
  Settings are listed under their franchise. A setting normally pays its franchise's rate, but can be given its own
  rate from a chosen month (`setting_rates`; a row with no rate goes back to the franchise rate). Each setting can
  count from/until a date (e.g. a handover) and can be exempt from the fee with a reason. In v1 these were hard-coded for particular
  schools (Quinton, Bidford, Henry Hinde); they are now data.
- **Import** (`/[club]/franchise/import`): per setting and month, paste the booking website’s **orders table** and
  **monthly transactions** table. The parsers in `src/lib/sales-import.ts` are ported from v1 with v1’s own test
  cases: rows must add up to the export’s Sum/Total lines, duplicates and out-of-month dates are refused, and a
  cut-off year is corrected only when it clearly matches the month (and reported).
- **Rules (in the database view `msf_lines`):** sales = the order totals (they already reflect refunds); refunds
  are evidence only and never deducted again; MSF per setting = sales × rate for that month, rounded to the penny;
  exempt settings pay nothing; orders outside a setting’s dates or left out (with a reason) don’t count.
- **Outputs:** monthly overview, a printable MSF statement per franchise (issued the 1st of the next month, due by
  the end of it, as in v1) and CSV downloads (summary, and every order and refund).

Code: `src/app/[club]/franchise/`, `src/lib/sales-import.ts`, `supabase/migrations/*_franchise.sql`.
Not carried over: v1’s Excel workbook export (CSV instead), the Tax-Free Childcare/voucher upload reference
sheet, and the refund-reconciliation checker; v1’s one-off seeded data for specific months.

## Sites

The places the club runs itself (Brookhurst, Coten End…), under `/[club]/sites`. Pulse, profit share and the
rota all hang off them. Each site can switch off Pulse's "full session" alerts where booking limits are used
to close sales, with a note saying why (a v1 special case, now a setting).

## Pulse

Weekly bookings for each site (operations access). Paste the booking website's weekly report into
`/[club]/pulse/import`; the parser ported from v1 (`src/lib/pulse/report-parser.ts`, with v1's 22 tests)
checks it and shows a preview before saving. One report per site per week. The database view
`weekly_report_totals` works out bookings, capacity, occupancy, full sessions and gross sales, so every
screen agrees. Week overview with an 8-week trend, and a site page with the day-by-day grid and manager notes.

## School profit share

For sites run in partnership with a school (finance access). Each site has an **agreement** (income basis,
VAT basis, loss rule, whether the school sees costs itemised or by category) and a **rate history** (the
school's percentage from a month). Each month:

1. Enter income and cost lines (recurring costs copy forward from last month).
2. **Mark as ready**, ticking that the figures are complete and checked.
3. **Publish.** If someone else in the club has finance access, it must be them: a second pair of eyes on
   every statement. Publishing freezes a snapshot of the statement (terms, lines, totals) as version 1.
4. To correct a statement, reopen the month and publish again with a reason the school sees (version 2…).
   A statement sent in error can be withdrawn.

The maths is in the database (`profit_month_totals`, `publish_profit_month`): profit = income − costs; under
the "zero" loss rule the school's share of a loss is £0; school share = share base × rate, half pennies
rounded away from zero once (as in v1).

**School portal:** add school contacts on the site's profit share page. They sign in to the Onside portal
(`/apply`) with an emailed link, like applicants, and see only their site's published statements, never the
working figures. Code: `src/app/[club]/profit-share/`, `src/components/profit-statement.tsx`,
`src/app/apply/statements/`, `supabase/migrations/*_profit_share.sql`.

## Rota

Operations access. Set up each site's regular **sessions** (`/[club]/rota/sessions`): day, times, staff
needed, whether it runs in term time, the holidays or every week, and the regular staff. *Make shifts* for up to
120 days at a time: bank holidays and closures (from Annual leave) are skipped, and term-time sessions skip
school holidays. Running it again only fills gaps. The week view lets you swap who's working, cancel a shift or
add a one-off one. **Cover:** open shifts and shifts whose person is on approved leave are listed for the next
two weeks. The database refuses double-booking and rostering anyone who isn't active staff. Staff see their own
shifts in the portal (`/apply/rota`).

v1 built the rota from an imported Excel workbook with many site-specific rules written into the code
(Brookhurst's second session start, Temple Herdewyke PE periods…). Those are now ordinary session templates.

## Payroll

Finance access. Pay periods run from the 26th to the 25th (named by the month they end in), as in v1.

- **Pay rates** (`/[club]/payroll/setup`): hourly or salaried, from a date. Rates are a history; to change pay,
  add a new rate.
- **Each period** (`/[club]/payroll`): every rostered shift that has happened is confirmed as rostered, confirmed
  with different hours (with a reason), or left out (with a reason). Confirming freezes the pay worked out by the
  database from the rate on that day. Once a shift's pay is decided, the rota can't change it until the decision
  is undone.
- **Handover:** when the period has ended and every shift is decided, *Hand over and lock* records the file's
  SHA-256 fingerprint and locks the period; download the CSV and send it to your payroll provider securely. Only
  an owner can reopen a handed-over period, with a reason.
- **New starters:** *Ask payroll to invite* emails your payroll provider the person's name, email, setting and
  start date (via Resend), and records that it was sent. This matches step 26 of the recruitment process.

Code: `src/app/[club]/rota/`, `src/app/[club]/payroll/`, `src/lib/rota.ts`, `supabase/migrations/*_rota_payroll.sql`.
Not carried over from v1: QuickBooks payroll comparison, rota emails to staff, and the Excel rota workbook.

## OnsideID (staff ID and school checks)

- **Staff ID:** in the Onside portal, *Your Onside ID* shows the member of staff's photo, name, role, club and
  whether they are **cleared to work with children**, with a ticking clock so a screenshot can't pass for it.
  Cleared means active with ID, right to work and DBS verified: the same checks as starting work (starting also needs KCSIE and allergies training in date)
  (`app.is_cleared()`, worked out every time the card opens).
- **Photos:** HR add a photo on the person's record (Overview → Details). Private `staff-photos` bucket.
- **School checks:** *People → School ID checks* (HR). Add a school to get its passcode (shown once), switch
  schools off, make new passcodes and see every check. Schools use `/check/<club>`: passcode plus the visitor's
  DBS certificate number.

Code: `src/app/apply/id/`, `src/app/check/[club]/`, `src/app/[club]/people/school-checks/`, `src/lib/photos.ts`,
`supabase/migrations/*_onside_id.sql`. Not carried over from v1: the Apple Wallet pass.

The person's photo and Onside ID status also show in their staff passport.

## The vault (sensitive documents)

ID, right-to-work, DBS and background check documents sit in a *Vault* panel on the person's Documents tab.
HR only, and opening one needs the authenticator code entered in the last 10 minutes (*Unlock with your code*);
the database enforces this too. Every opening is logged and shown next to the file.

## Central record

`/[club]/central-record` (HR managers and owners) and its CSV follow the single central record in Keeping
Children Safe in Education and the EYFS framework (September 2025): name, date of birth, address, role, start
date, then for identity, right to work, enhanced DBS (certificate number), children's barred list, prohibition
from teaching, overseas checks, qualifications, references and Childcare Act disqualification: whether done, the
date, the evidence seen and who verified it. Safeguarding and paediatric first aid come from qualifications, like
the staff passport. Rows flag missing details Ofsted look for. Built in `src/lib/central-record.ts` (tested) from
the `central_record` view; who verified a check comes from `app.checker_email()`, HR only.

## Zinc background checks

Clubs send DBS, right-to-work and other checks through [Zinc](https://zincwork.com) (Partner API v2).

1. **Connect (owner):** Team & access → *Zinc background checks*. Paste the Zinc API key (Zinc → company
   settings → API keys). The webhook signing token (Zinc supplies this: integrations@zincwork.com) is optional:
   without it Zinc’s automatic updates are refused and HR press *Refresh*. The key is tested against Zinc,
   then it (and the token, if given) is stored encrypted in Supabase Vault. Choose the package.
2. **Send (HR):** on a person’s record, *Background checks* → confirm → Zinc emails the candidate. The DBS,
   barred-list and right-to-work checks move to *Requested*.
3. **Updates:** Zinc calls `/api/zinc/webhook/<request id>`. The signature is checked with the club’s token,
   then the latest result is fetched from Zinc and saved (the message body itself is never trusted).
   HR can also press *Refresh*.
4. **Review (HR):** open the report in Zinc or save the PDF to documents. When DBS certificate details come
   back, *I’ve reviewed it – record DBS check* fills in the DBS check. When right to work comes back clear,
   *I’ve reviewed it – record right to work* does the same for that check. Zinc never verifies a check by itself.

Vault is enabled by default on Supabase (hosted and local). Ask Zinc for a sandbox account for testing.
Code: `src/lib/zinc.ts` (client), `src/app/api/zinc/webhook/`, `src/app/[club]/people/zinc-actions.ts`,
`supabase/migrations/*_zinc.sql`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app locally |
| `npm run typecheck` / `npm run lint` / `npm run format` | Checks and formatting |
| `npm run db:reset` | Rebuild the local database from the migrations |
| `npm run test:db` | Run the database security tests (needs `psql`; uses local Supabase by default) |
| `npm run test:unit` | Run the unit tests (gap detection, contract placeholders, sales import, Pulse parser, profit share and payroll helpers) with Node’s test runner |
| `npm run db:types` | Generate `src/lib/database.types.ts` from the local database |

## Project layout

```
supabase/
  migrations/        Database schema, rules and permissions — the heart of the security model
  tests/             security.test.sql: proves each rule (run with npm run test:db)
  templates/         Invite and password-reset emails
  config.toml        Local Supabase settings (two-step sign-in on, sign-ups off)
src/
  proxy.ts           Refreshes the session; sets a per-request Content Security Policy
  lib/
    auth.ts          requireUser(), requireMember(), requireFinance(), requireOperations(), requireApplicant()
    actions.ts       Form parsing, friendly errors, redirect-with-message helpers
    supabase/        server.ts (user's session — use this), admin.ts (narrow exceptions only, see its comment)
    labels.ts        All display wording for database values
    types.ts         Domain types matching the database
  components/        HubShell (branded frame), Gate (signed-out pages), small UI pieces
  app/
    sign-in, mfa, account, auth/confirm, forgot-password   Signing in
    apply/           Onside portal: applicants, staff (signing, leave, shifts) and school contacts (statements)
    [club]/          Everything inside a club: people, recruitment, documents, leave, central-record,
                     pulse, rota, payroll, profit-share, franchise, sites, team
    reference/[token] Public form a referee fills in (no account needed)
    globals.css      The one stylesheet, carrying over the Onside brand
public/              Logos, Roboto fonts, app icons (from v1)
```

## Conventions

- **Pages are server components.** They call `requireMember(clubSlug, allowedRoles)` first, then
  query with the user’s own Supabase client. No client-side data fetching.
- **Writes are server actions** in an `actions.ts` next to the page. Each one: validates with Zod
  (`parseForm`), calls `requireMember` again (never trust a hidden field for permissions), takes
  the club id from the membership (never from the form), and ends with `backWith(path, 'notice' | 'error', message)`.
  Build that path with `pathFrom(form, …)`, which only lets valid slugs and ids through.
- **Business rules go in the database** (a trigger or a `security definer` function), with a test
  in `supabase/tests/security.test.sql`. The UI only hides buttons people can’t use.
- **Errors:** rules raise plain-English messages; `friendlyError()` shows those and hides anything else.
- **Styling:** one stylesheet, `src/app/globals.css`, organised in numbered sections. Use its
  classes (`panel`, `table`, `pill`, `button`, `field`…); no inline styles (the CSP is strict).
- **Colours:** the Onside brand (charcoal, red, the logo) frames every page. Each module family has its own
  colour: people & recruitment blue, Pulse green, rota raspberry, franchise/payroll/profit share purple, and red and
  charcoal for home and settings. `src/lib/themes.ts` maps each section to a family; the shell adds a `t-<family>`
  class, and components use `var(--accent)`, `--accent-deep` and `--accent-soft` rather than a fixed colour.
  A new module picks a family there (or adds one in section 1 of `globals.css`).
- **Wording** lives in `src/lib/labels.ts`, not scattered through pages.

### Adding a new module (e.g. probation reviews)

1. New migration: tables with `org_id` + composite foreign keys `(org_id, x_id)`, `enable row level security`,
   policies using `app.is_hr` / `app.is_recruiter` / `app.has_role` / `app.is_finance` / `app.is_operations`, and the `audit.record()` trigger.
2. Tests for each rule in `supabase/tests/security.test.sql`; run `npm run test:db`.
3. Pages under `src/app/[club]/<module>/`, actions next to them, a link in `components/hub-shell.tsx`
   and a tile on `src/app/[club]/page.tsx`.

## Deploying

1. Create a Supabase project in the **London (eu-west-2)** region. Push migrations with
   `supabase link` then `supabase db push`.
2. In the dashboard, match `supabase/config.toml`: sign-ups off, TOTP MFA on, minimum password 12,
   leaked-password protection on, and the two email templates. Set Site URL and redirect URL
   (`https://<your-domain>/auth/confirm`). Configure custom SMTP for auth emails.
   Add the magic-link template too (`supabase/templates/magic-link.html`, used for the Onside portal).
3. Create a Vercel project from this repo (region London `lhr1`). Set the variables from
   `.env.example`. `SUPABASE_SECRET_KEY` is server-only.
4. Turn on Supabase point-in-time recovery and check the backup policy suits your retention needs.
5. Work through the go-live checklist in [SECURITY.md](SECURITY.md).

## Roadmap

Done in v2: clubs and roles, two-step sign-in, people and the 12 safer-recruitment checks,
documents, vacancies, the 30-step recruitment process, references with a one-time referee link,
safeguarding declarations, clearance to start (with automatic withdrawal), central record and CSV export,
team invitations, audit trail, Zinc background checks (DBS, right to work) with signed webhooks,
applicant portal, contracts and policies with e-signatures, annual leave, franchise MSF statements,
sites, Pulse, school profit share with a school portal, rota with cover, payroll with locked handovers
and new-starter requests.

Still to do:

- Starter packs (several documents sent together), probation reviews, generated PDF copies on Onside stationery
- Staff self-service (own profile, training certificates); email alerts (leave decisions, new shifts, cover needed)
- QuickBooks payroll comparison; profit share income pulled straight from Pulse/booking data
- Planner alerts and the iPhone wrapper
- Scheduled deletion of old records once retention periods are agreed
- Rota and payroll history from v1 (staff, checks, personal details and qualifications were imported on 6 Dec 2026
  from the v1 HR handover export)
