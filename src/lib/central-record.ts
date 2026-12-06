// The central record (single central record) for one person, in the order schools,
// Ofsted and Keeping Children Safe in Education expect. Used by the page and the CSV
// so both always show the same thing.
//
// What the guidance asks for:
//   KCSIE (Part 3): identity, enhanced DBS, children's barred list, prohibition from
//     teaching, further checks for people who have lived or worked overseas, professional
//     qualifications, right to work: whether each was done and the date.
//   EYFS (from September 2025, 3.14): also staff qualifications, references, the DBS
//     certificate number, the date it was obtained and who obtained (saw) it.
//   Good practice: full name, address, date of birth, role, start date, the evidence seen.
// Safeguarding and paediatric first aid training come from the staff passport
// (qualifications), so they match what the rest of the hub shows.

import { staffPassport, type PassportItem } from './compliance.ts';
import type { CentralRecordRow, CheckStatus } from './types.ts';

export type RecordCheck = {
  key: string;
  /** Column heading on wide screens. */
  head: string;
  /** Label on phones, where there is no heading row. */
  short: string;
  /** Full wording, for screen readers and the full record. */
  full: string;
  status: CheckStatus;
  date: string | null;
  /** Evidence seen, certificate number or course details. */
  detail: string | null;
  /** Email of whoever verified it in the hub. */
  by: string | null;
  /** Something Ofsted would expect that isn't recorded yet. */
  gap: string | null;
};

type QualificationLike = {
  category: string | null;
  title: string;
  completed_on: string | null;
  expires_on: string | null;
  no_expiry: boolean;
};

const trainingStatus = (item: PassportItem | undefined): CheckStatus => {
  if (!item) return 'pending';
  if (item.state === 'not_required') return 'not_required';
  if (item.state === 'valid') return 'verified';
  if (item.state === 'expired') return 'needs_action';
  return 'pending';
};

const trainingDetail = (item: PassportItem | undefined, formatDate: (d: string) => string) => {
  if (!item) return null;
  if (item.state === 'valid') return item.expiresOn ? `Valid until ${formatDate(item.expiresOn)}` : 'No expiry';
  if (item.state === 'expired' && item.date) return `Expired ${formatDate(item.date)}`;
  if (item.state === 'not_required') return 'Marked not required';
  return null;
};

const verified = (status: CheckStatus) => status === 'verified';

export function recordChecks(
  r: CentralRecordRow,
  qualifications: QualificationLike[],
  exemptions: string[],
  today: string,
  formatDate: (d: string) => string,
): RecordCheck[] {
  const passport = staffPassport(
    { work_area: r.work_area },
    [
      { type: 'identity', status: r.identity_status },
      { type: 'right_to_work', status: r.right_to_work_status },
      { type: 'dbs', status: r.dbs_status },
    ],
    qualifications,
    today,
    exemptions,
  );
  const safeguarding = passport.find((i) => i.key === 'safeguarding');
  const firstAid = passport.find((i) => i.key === 'first_aid');
  const evidenceGap = (status: CheckStatus, evidence: string | null) =>
    verified(status) && !evidence ? 'Add the evidence seen' : null;

  return [
    {
      key: 'identity', head: 'ID', short: 'ID', full: 'Identity',
      status: r.identity_status, date: r.identity_checked_on, detail: r.identity_evidence, by: r.identity_checked_by,
      gap: evidenceGap(r.identity_status, r.identity_evidence),
    },
    {
      key: 'right_to_work', head: 'Right to work', short: 'RTW', full: 'Right to work in the UK',
      status: r.right_to_work_status, date: r.right_to_work_checked_on, detail: r.right_to_work_evidence,
      by: r.right_to_work_checked_by, gap: evidenceGap(r.right_to_work_status, r.right_to_work_evidence),
    },
    {
      key: 'dbs', head: 'DBS', short: 'DBS', full: 'Enhanced DBS certificate',
      status: r.dbs_status, date: r.dbs_checked_on,
      detail: [r.dbs_certificate && `No. ${r.dbs_certificate}`, r.dbs_evidence].filter(Boolean).join(' · ') || null,
      by: r.dbs_checked_by,
      gap: verified(r.dbs_status) && !r.dbs_certificate ? 'Add the certificate number' : null,
    },
    {
      key: 'barred_list', head: 'Barred list', short: 'Barred', full: 'Children’s barred list',
      status: r.barred_list_status, date: r.barred_list_checked_on, detail: null, by: r.barred_list_checked_by, gap: null,
    },
    {
      key: 'prohibition', head: 'Prohibition', short: 'Prohib.', full: 'Prohibition from teaching',
      status: r.prohibition_status ?? 'pending', date: r.prohibition_checked_on, detail: null, by: r.prohibition_checked_by, gap: null,
    },
    {
      key: 'overseas', head: 'Overseas', short: 'Overseas', full: 'Overseas checks',
      status: r.overseas_status, date: r.overseas_checked_on, detail: r.overseas_evidence, by: null, gap: null,
    },
    {
      key: 'qualifications', head: 'Qualifications', short: 'Quals', full: 'Qualifications',
      status: r.qualifications_status, date: r.qualifications_checked_on, detail: r.qualifications_evidence, by: null, gap: null,
    },
    {
      key: 'references', head: 'References', short: 'Refs', full: 'References',
      status: r.references_status ?? 'pending', date: r.references_checked_on, detail: null, by: null, gap: null,
    },
    {
      key: 'disqualification', head: 'Disqual.', short: 'Disq.', full: 'Childcare disqualification declaration',
      status: r.disqualification_status, date: r.disqualification_checked_on, detail: null, by: null, gap: null,
    },
    {
      key: 'safeguarding', head: 'Safeguarding', short: 'Safeguard', full: 'Safeguarding training',
      status: trainingStatus(safeguarding), date: null, detail: trainingDetail(safeguarding, formatDate), by: null, gap: null,
    },
    {
      key: 'first_aid', head: 'First aid', short: 'First aid', full: 'Paediatric first aid',
      status: trainingStatus(firstAid), date: null, detail: trainingDetail(firstAid, formatDate), by: null, gap: null,
    },
  ];
}

/** Personal details Ofsted expect on the record that are missing. */
export function personalGaps(r: CentralRecordRow): string[] {
  return [
    !r.date_of_birth && 'date of birth',
    !r.home_address && 'address',
    !r.start_date && 'start date',
    !r.job_title && 'role',
  ].filter((v): v is string => Boolean(v));
}

/** Everything missing from this person's record, for the "record incomplete" flag. */
export function recordGaps(r: CentralRecordRow, checks: RecordCheck[]): string[] {
  return [...personalGaps(r), ...checks.map((c) => c.gap && `${c.full.toLowerCase()}: ${c.gap.toLowerCase()}`)]
    .filter((v): v is string => Boolean(v));
}
