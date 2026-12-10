# Security

Onside Hub holds safeguarding records: DBS details, identity and right-to-work
documents, references and declarations about people who work with children.
The design assumes the web layer **will** have bugs, and makes sure the database
still refuses anything it shouldn’t allow.

## How it is protected

| Risk | Protection | Where |
| --- | --- | --- |
| Stolen or guessed password | A password on its own opens nothing. Owner, HR manager and recruiter need an authenticator app: their roles count **only** in a two-step session (`aal2`), checked by the database itself. Other team members have no password; they sign in with a one-time code emailed to them (owner's decision, 8 Dec 2026) | `app.has_role()`, `app.trusted_session()`, `lib/auth.ts` |
| Strangers setting up their own club | Only someone who already owns a club (two-step session) can create another; the first club on an empty hub is the one exception | `create_organisation()`, `can_create_organisation()` |
| One club seeing another’s data | Every table has `org_id` and row level security; composite foreign keys stop records being linked across clubs | all migrations |
| Recruiter overreach | Only HR managers/owners can verify checks, complete vetting and safeguarding steps, read declarations, open identity/RTW/DBS files, review references, or approve a start | triggers `app.guard_*`, policies |
| Skipping safer-recruitment steps | `approve_start()` refuses while any required step, check, reference or declaration is missing. DBS, barred list, identity, right to work, references, role scope and safeguarding training can never be waived | `start_blockers()`, `app.mandatory_check()` |
| A check lapsing after someone starts | If a verified check changes, clearance to start is withdrawn automatically, with the reason | `app.revoke_clearance_on_check_change()` |
| Tampering with history | Audit trail written by triggers; cannot be edited or deleted, even by admins. It records who changed which fields, not the sensitive values | `audit.events` |
| Referee link abuse | 256-bit random token; only its SHA-256 hash is stored; works once; expires in 21 days; referee sees only the candidate’s name, the club and the role | `issue_reference_link()`, `submit_reference()` |
| Applicants seeing more than their own | Applicants have no club membership; policies give them only their own person row, check statuses, application and form — never recruitment steps, references, documents or other people | `app.is_self()`, applicant policies |
| Account takeover via emailed links | Applicants sign in by one-time link. Team members with the staff role sign in by one-time code, good for seven days, which can never give an admin role or open the vault. Owner, HR and recruiter emails are never sent a code or link, so those logins always need password + authenticator. Logins are linked to person records only by the server | `team_sign_in_method()`, `app.code_verified()`, `is_team_email()`, `link_person_login()` |
| Applicants uploading files | An applicant can add only their own CV, ID, right-to-work and qualification files (never a DBS certificate), into their own folder; the database marks each as theirs and waiting for review, whatever is sent. They can list what they sent and HR's decision, but can't open, change or delete a file. HR accepts or sends back through one function; accepting never verifies a check, and ID and right-to-work files stay in the vault (HR only, recent authenticator code) | `app.guard_document_upload()`, `app.applicant_document()`, `review_applicant_file()` |
| Altering an applicant’s statement | Staff can accept or send back a form but can’t change the answers; applicants can’t edit after submitting unless sent back | `app.guard_form()` |
| Sensitive disclosures typed into forms | The applicant declaration only records yes/no; the database refuses free-text details from anyone but HR | `app.guard_declaration()` |
| Disputed or altered contracts | The database fills in the template and stores the exact text (or PDF) with its SHA-256 fingerprint and the signer’s statement; nobody can edit a sent document, and templates are versioned, never edited | `send_document()`, `app.guard_template()` |
| Signing as someone else | Only the person the document was sent to can sign as employee, typing the name on their record; only HR can countersign, and not for their own document; recruiters can’t see contracts (they contain pay) | `sign_document()` |
| Overspent or self-approved leave | Days and balances are worked out by the database; approval is refused if it would overspend, and HR can’t decide their own leave; staff can only request against their own allowance and can’t change a decided request | `decide_leave()`, `app.prepare_leave_request()` |
| Franchise figures seen or changed | Only the owner (two-step sign-in) and members with finance access (two-step, or for the staff role a recent emailed code) can see franchises, sales or fees; sales are written only by the import function, fees are calculated by the database, and leaving an entry out needs a reason and is audited | `app.is_finance()`, `import_sales_month()`, `msf_lines` |
| Profit share statements altered or sent unchecked | Months move draft → ready → published only through database functions; nothing changes outside a draft; a second finance member must publish if there is one; published statements are frozen snapshots that can't be edited or deleted, only replaced by a new version with a reason or withdrawn with a reason | `publish_profit_month()`, `app.guard_profit_month()` |
| Schools seeing more than their statements | School contacts have no club membership; they see only their own site's published, unwithdrawn statements, never working figures, agreements or other sites. Their login is linked only by the server | `app.is_school_contact()`, `link_school_login()` |
| Wrong or altered pay | Pay is worked out by the database from the rate in force on the day and frozen when a shift is confirmed; rates are a history (no edits); changing hours needs a reason; a shift with a pay decision can't be changed on the rota; payroll entries can only be written by the functions | `confirm_shift_pay()`, `app.guard_shift()` |
| Payroll changed after it's been sent | Handing over a period needs every worked shift decided, records the file's SHA-256 and locks the period; only an owner can reopen it, with a reason, all audited | `hand_over_payroll()`, `reopen_payroll()` |
| DBS details emailed to the wrong place | The rota only emails a school when someone says yes after a swap. It goes to the site's own contact, which only HR or the owner can set; rota managers can't change it and never see the DBS number, which the server reads straight into the email. Nothing is sent unless the DBS check is verified, and every email is recorded and audited | `staff_change_notice()`, `app.guard_site_contact()`, `staff_change_notices` |
| Rota mistakes | No double-booking; only active staff can be rostered; staff see only their own shifts and never pay; leave shown on the rota only to managers | `app.guard_shift()`, `app.on_leave()` |
| Someone at an unlocked HR laptop opening ID documents | The vault: identity, right-to-work, DBS and screening files need the authenticator code entered in the last 10 minutes to open or delete (restrictive storage and table policies, so the database enforces it, not just the app). Every opening of a staff document is logged, and the log can't be edited | `app.recent_mfa()`, `log_document_open()`, `document_opens` |
| Malicious uploads | Type checked from the file’s bytes (PDF, JPEG, PNG, HEIC only), 10 MB limit, random storage path, private bucket, 60-second signed download links | `lib/files.ts`, storage policies |
| Injected scripts (XSS) | Strict Content Security Policy with per-request nonce; React escaping; no `dangerouslySetInnerHTML` | `src/proxy.ts` |
| Clickjacking, sniffing, leaks via referrer | `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `Referrer-Policy: no-referrer`, HSTS | `next.config.ts` |
| Cached personal data | `Cache-Control: private, no-store` on every page | `next.config.ts` |
| Forged form posts (CSRF) | Next.js server actions only accept same-origin requests; cookies are `SameSite=Lax` | framework |
| Open redirects | `?next=` only accepts paths on this site; post-action redirects are built only from validated slugs and ids | `lib/safe-next.ts`, `pathFrom()` |
| Spreadsheet formula injection | CSV cells starting with `= + - @` are neutralised | central record export |
| Account enumeration | Sign-in and reset show the same message whether or not the email exists | `sign-in/actions.ts` |
| Leaked secret key | The Supabase secret key is used only for invitations, two-step resets (after the owner check), Zinc, applicant sign-in and the school check photo | `lib/supabase/admin.ts` |
| School ID check guessed or abused (OnsideID) | Needs the club link, the school’s own passcode (10 characters, stored only as a bcrypt hash, shown once) **and** the visitor’s 12-digit DBS number. Wrong guesses are limited per device (10 in 15 minutes) and per club (50 in 15 minutes), each school to 60 checks an hour. Every attempt is logged for HR, with a keyed hash of the device’s address, never the address. The school sees only name, role, photo, cleared or not, and the DBS month. HR can switch a school off or change its passcode at any time | `check_staff_id()`, `id_checks` |
| Zinc API keys exposed | Stored encrypted in Supabase Vault, per club; readable only by the server role, never sent to the browser or shown again | `zinc_credentials()` |
| Forged Zinc results | Webhook must carry a valid HMAC-SHA256 signature for that club; the result is then re-fetched from Zinc rather than taken from the message; only the server role can write results, and HR still verifies the check | webhook route, `apply_zinc_update()` |
| Duplicate or lost Zinc orders | A request is claimed in the database before Zinc is called (one open request per person); it is only withdrawn when Zinc definitely created nothing | `sendBackgroundCheck()` |
| Brute force | Supabase Auth rate limits sign-in, codes and emails | `supabase/config.toml` |

`supabase/tests/security.test.sql` proves the database rules (290+ assertions). Run it with
`npm run test:db` before every release and in CI.

## Rules for developers

1. Use `lib/supabase/server.ts` (the user’s session) for all data. The admin client is limited to the
   uses listed in `lib/supabase/admin.ts`.
2. Every new table: `org_id`, row level security on, policies via `app.*` helpers, audit trigger, tests.
3. Don’t trust ids from forms for permissions: call `requireMember()` and take the club id from it.
4. Put rules in the database, not only in the UI.
5. Never log personal data. `friendlyError()` logs only error codes and messages.
6. Don’t record medical or criminal details in ordinary notes. Use the declaration, which only HR can see.

## Go-live checklist

- [ ] Supabase project in the UK (London) region; Vercel functions in `lhr1`
- [ ] Dashboard auth settings match `supabase/config.toml` (sign-ups off, TOTP on, 12-character
      passwords, leaked-password protection, refresh token rotation)
- [ ] Custom SMTP set up for auth emails; templates use `/auth/confirm?token_hash=…`
- [ ] At least two owners, so access can be recovered if one loses their phone
- [ ] `npm run test:db` passes against the hosted schema (run against a branch or staging project)
- [ ] `npm audit` clean; Dependabot or Renovate enabled
- [ ] Point-in-time recovery on; a restore has been tested
- [ ] Data protection impact assessment (DPIA) written; privacy notice for staff and applicants updated
- [ ] Retention periods agreed (e.g. unsuccessful applicants, DBS certificate details) — a scheduled
      deletion job is on the roadmap
- [ ] Independent penetration test before holding real records

## Known limits

- An owner can reset two-step sign-in for anyone in their club. If that person also belongs to
  another club, this affects their login there too (they still need their password).
- An owner adding an existing account by email learns that the email has an account.
- Applicant sign-in links work for whoever controls the applicant’s inbox, like any email-based sign-in.
- The same is true of team sign-in codes: whoever controls a staff member’s inbox can sign in as them, including
  any finance or operations access the owner has given that person (payroll, pay rates, profit share, rota, Pulse).
  Give that access only to people whose email has its own two-step sign-in. HR records and the vault are not
  reachable this way.
- The IP address and browser stored with a signature are as reported by the browser and network; they are
  supporting evidence, not proof of identity. The main evidence is the signed-in account and typed name.
- Signed copies are printed or saved as PDF by the browser; the database record is the authoritative copy.
- Referee links can be used by whoever has the email. Staff should confirm the referee by phone
  before verifying a reference. The review notes field asks for this.
- There is no automated deletion of old records yet (see the checklist).
- Zinc’s docs sign `JSON.stringify(body)` in their example, which can differ from the raw bytes, so both
  are accepted. Confirm with Zinc which they sign and remove the fallback if you can.
- The payroll file is downloaded and sent to the payroll provider by hand (not emailed by the app), so it
  doesn't sit in mailboxes. Its fingerprint is recorded so you can show which file was handed over.
- The "second person publishes" rule for profit share only applies when the club has more than one person with
  finance access; a sole owner can publish their own statements.
- Zinc doesn’t document webhook retries. If a webhook is missed, HR’s *Refresh* button catches up.
- OnsideID: the per-device limit relies on the device hash the app sends, so someone calling the database
  directly can avoid it. The per-club limit (50 wrong passcodes in 15 minutes) still makes guessing a passcode
  hopeless, but a flood of wrong passcodes can pause school checks for that club for up to 15 minutes. Schools
  can always phone the office. A school that knows its passcode can look up whether a DBS number belongs to
  Onside staff, so give passcodes only to schools you work with and switch them off when you stop.

## Reporting a problem

Email the Onside Hub owner. Don’t open public issues for security problems.
