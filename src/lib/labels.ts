// Human-readable labels for database values. Keep wording here, not in pages.
import type {
  CheckStatus,
  CheckType,
  DocumentKind,
  Outcome,
  PersonStatus,
  ReferenceStatus,
  Role,
  Stage,
  TaskStatus,
  TaskResult,
  WorkArea,
} from './types';

export const roleLabels: Record<Role, string> = {
  owner: 'Owner',
  hr_manager: 'HR manager',
  recruiter: 'Recruiter',
  staff: 'Staff',
};

export const personStatusLabels: Record<PersonStatus, string> = {
  applicant: 'Applicant',
  active: 'Active',
  left: 'Left',
};

export const workAreaLabels: Record<WorkArea, string> = {
  school_coaching: 'School coaching',
  wraparound: 'Wraparound',
  non_teaching: 'Non-teaching',
};

/** In the order they appear on a person's record. */
export const checkTypeLabels: Record<CheckType, string> = {
  scope: 'Role & requirements',
  identity: 'Identity',
  right_to_work: 'Right to work',
  dbs: 'DBS',
  barred_list: 'Children’s barred list',
  prohibition: 'Prohibition from teaching',
  references: 'References',
  employment_history: 'Employment history',
  qualifications: 'Qualifications',
  overseas: 'Overseas checks',
  disqualification: 'Disqualification',
  safeguarding_training: 'Safeguarding training',
  first_aid: 'Paediatric first aid',
};

/** Must match app.mandatory_check() in the database. */
export const mandatoryChecks: ReadonlySet<CheckType> = new Set([
  'scope',
  'identity',
  'right_to_work',
  'dbs',
  'barred_list',
  'references',
  'safeguarding_training',
]);

export const checkStatusLabels: Record<CheckStatus, string> = {
  pending: 'Pending',
  requested: 'Requested',
  verified: 'Verified',
  needs_action: 'Action needed',
  not_required: 'Not required',
};

export const stageLabels: Record<Stage, string> = {
  enquiry: 'Enquiry & application',
  shortlisting: 'Shortlisting',
  references: 'References',
  interview_one: 'Phase 1 interview',
  pre_practical: 'Before the practical',
  practical: 'Phase 2 practical',
  conditional_offer: 'Conditional offer',
  vetting: 'Safer recruitment checks',
  contract: 'Contract',
  starter_meeting: 'Starter meeting',
  admin_setup: 'Induction & admin setup',
  probation: 'Probation review',
};

export const outcomeLabels: Record<Outcome, string> = {
  active: 'In progress',
  on_hold: 'On hold',
  hired: 'Hired',
  rejected: 'Not progressed',
  withdrawn: 'Withdrawn',
};

export const taskStatusLabels: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
  not_applicable: 'Not applicable',
};

export const taskResultLabels: Record<TaskResult, string> = {
  pending: 'No decision',
  pass: 'Pass',
  hold: 'Hold',
  decline: 'Decline',
};

export const queueLabels: Record<string, string> = {
  recruitment: 'Recruitment lead',
  interview: 'Interview panel',
  vetting: 'Vetting (HR)',
  safeguarding: 'Safeguarding (HR)',
  people: 'People admin',
  payroll: 'Payroll',
  training: 'Training',
  line_manager: 'Line manager',
};

export const referenceStatusLabels: Record<ReferenceStatus, string> = {
  draft: 'Not sent',
  sent: 'Waiting for referee',
  received: 'Received – needs review',
  verified: 'Verified',
  concern: 'Concern raised',
};

export const documentKindLabels: Record<DocumentKind, string> = {
  cv: 'CV',
  identity: 'Identity',
  right_to_work: 'Right to work',
  dbs: 'DBS certificate',
  qualification: 'Qualification',
  reference: 'Reference',
  contract: 'Contract',
  training: 'Training certificate',
  screening_report: 'Background check report',
  other: 'Other',
};

/** Only HR managers and owners can open these. Must match app.restricted_document(). */
export const restrictedDocuments: ReadonlySet<DocumentKind> = new Set([
  'identity',
  'right_to_work',
  'dbs',
  'screening_report',
]);

/** Colour of a status pill. */
export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info';

export function checkTone(status: CheckStatus): Tone {
  if (status === 'verified' || status === 'not_required') return 'good';
  if (status === 'needs_action') return 'bad';
  if (status === 'requested') return 'info';
  return 'neutral';
}

export function referenceTone(status: ReferenceStatus): Tone {
  if (status === 'verified') return 'good';
  if (status === 'concern') return 'bad';
  if (status === 'received') return 'warn';
  if (status === 'sent') return 'info';
  return 'neutral';
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/London',
  }).format(new Date(value));
}

export const templateKindLabels: Record<import('./types').TemplateKind, string> = {
  contract: 'Contract',
  policy: 'Policy',
};

export function signatureStatus(status: import('./types').SignatureStatus): { label: string; tone: Tone } {
  switch (status) {
    case 'awaiting_employee':
      return { label: 'Waiting for employee', tone: 'info' };
    case 'awaiting_employer':
      return { label: 'Needs countersigning', tone: 'warn' };
    case 'completed':
      return { label: 'Signed', tone: 'good' };
    case 'declined':
      return { label: 'Declined', tone: 'bad' };
    case 'voided':
      return { label: 'Withdrawn', tone: 'neutral' };
  }
}

/** Compact date for dense lists: "19 Nov 26". */
export function formatShortDate(value: string | null | undefined): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Europe/London',
  }).format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value));
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London',
  }).format(new Date(value));
}

export function leaveStatus(status: import('./types').LeaveStatus, cancelRequested = false): { label: string; tone: Tone } {
  if (status === 'approved' && cancelRequested) return { label: 'Cancellation requested', tone: 'warn' };
  switch (status) {
    case 'pending':
      return { label: 'Waiting for approval', tone: 'info' };
    case 'approved':
      return { label: 'Approved', tone: 'good' };
    case 'declined':
      return { label: 'Declined', tone: 'bad' };
    case 'withdrawn':
      return { label: 'Withdrawn', tone: 'neutral' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral' };
  }
}

export const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** ISO weekday numbers (1 = Monday) as "Mon, Tue, Wed". */
export function workingDaysLabel(days: number[]): string {
  return [...days].sort().map((d) => weekdayNames[d - 1]).join(', ');
}

/** "3 Mar 2031" or "3 – 5 Mar 2031". */
export function formatRange(from: string, to: string): string {
  return from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

/** Days shown without needless decimals: 16.8, 3, 0.5. */
export function formatDays(value: number): string {
  const n = Number(value);
  return `${Number.isInteger(n) ? n : n.toFixed(1).replace(/\.0$/, '')} day${n === 1 ? '' : 's'}`;
}

/** 123456 → "£1,234.56"; null → "—". */
export function formatPounds(pence: number | null | undefined): string {
  if (pence == null) return '—';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(Number(pence) / 100);
}

/** "2026-11" or "2026-11-01" → "November 2026". */
export function formatMonth(value: string): string {
  return new Date(`${value.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

export const holidayPayMethodLabels: Record<import('./types').HolidayPayMethod, string> = {
  rolled_up: 'Rolled up, paid each month',
  termly: 'Built up, paid Dec, Apr and Aug',
  none: 'None (books paid leave)',
};

/** 1207 → "12.07%". */
export function formatBasisPoints(bp: number): string {
  return `${(bp / 100).toFixed(2)}%`;
}

export const siteKindLabels: Record<import('./types').SiteKind, string> = {
  wraparound: 'Wraparound',
  school_coaching: 'School coaching',
  holiday_club: 'Holiday club',
  other: 'Other',
};

/** OnsideID school check log (public.id_checks.outcome). */
export const idCheckOutcomeLabels: Record<string, { label: string; tone: Tone }> = {
  match: { label: 'Found', tone: 'good' },
  no_match: { label: 'No one with that DBS number', tone: 'warn' },
  bad_passcode: { label: 'Wrong passcode', tone: 'bad' },
  too_many: { label: 'Blocked: too many tries', tone: 'bad' },
};

/** Who a single central record report is produced for (central_record_exports.purpose). */
export const scrPurposeLabels: Record<string, string> = {
  ofsted: 'Ofsted inspection',
  school: 'A school we work in',
  local_authority: 'Local authority or LADO',
  internal: 'Internal audit',
  other: 'Other',
};
