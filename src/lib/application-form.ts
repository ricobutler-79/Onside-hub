// The applicant's application form: shape, parsing from a posted form, and the
// completeness checks run on submit (including explained employment gaps).
// Shared by the applicant portal and the staff review panel.

export const MAX_HISTORY = 8;
export const MAX_QUALIFICATIONS = 6;
export const REFEREES = 2;
const GAP_MONTHS = 3;

export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

export const HISTORY_KINDS = ['job', 'education', 'volunteering'] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];
export const historyKindLabels: Record<HistoryKind, string> = { job: 'Job', education: 'Education', volunteering: 'Volunteering' };

export const REFEREE_KINDS = ['employer', 'teacher', 'other'] as const;
export type RefereeKind = (typeof REFEREE_KINDS)[number];
export const refereeKindLabels: Record<RefereeKind, string> = {
  employer: 'Employer or manager',
  teacher: 'Teacher or tutor',
  other: 'Other professional',
};

export type HistoryEntry = {
  /** Job, education or volunteering. Older forms don't have it. */
  kind?: string;
  organisation: string;
  role: string;
  from: string; // YYYY-MM
  to: string; // YYYY-MM, or '' when current
  current: boolean;
  with_children: boolean;
  reason_leaving: string;
  /** What they did there, in their own words. Optional; older forms don't have it. */
  summary?: string;
};
export type Qualification = { title: string; provider: string; achieved: string; /** Level or grade obtained. */ level?: string };
export type Referee = {
  name: string; email: string; organisation: string; relationship: string; contact_before_offer: string;
  /** Employer, teacher (for school and college leavers) or other professional. */
  kind?: string;
};

export type ApplicationFields = {
  phone: string;
  address_line1: string;
  address_line2: string;
  town: string;
  postcode: string;
  date_of_birth: string;
  emergency_name: string;
  emergency_relationship: string;
  emergency_phone: string;
  right_to_work: string; // 'yes' | 'no'
  driving_licence: string; // 'full' | 'provisional' | 'none'
  days: string[];
  availability_notes: string;
  history: HistoryEntry[];
  gaps: string;
  qualifications: Qualification[];
  referees: Referee[];
  /** They have told their referees and agree to us contacting them. */
  referees_consent?: boolean;
  statement: string;
  confirm_true: boolean;
  confirm_checks: boolean;
};
export type ApplicationAnswers = Partial<ApplicationFields>;

const limits: Record<string, number> = {
  phone: 30, address_line1: 120, address_line2: 120, town: 80, postcode: 10, date_of_birth: 10,
  emergency_name: 120, emergency_relationship: 60, emergency_phone: 30, right_to_work: 3,
  driving_licence: 12, availability_notes: 500, gaps: 3000, statement: 4000,
  organisation: 120, role: 120, from: 7, to: 7, reason_leaving: 300, summary: 600, kind: 20, level: 60,
  title: 160, provider: 120, achieved: 7, name: 120, email: 254, relationship: 120, contact_before_offer: 3,
};

/** Trim, strip control characters and cap a text field. */
function clean(value: FormDataEntryValue | null, key: string): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, limits[key] ?? 200);
}
const month = (v: string) => (/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(v) ? v : '');
const oneOf = (v: string, allowed: string[]) => (allowed.includes(v) ? v : '');

/**
 * Most recent first: whatever they are still doing, then by when it ended, then by when it
 * started. Entries with no dates go last, in the order they were typed.
 */
export function sortHistory(history: HistoryEntry[]): HistoryEntry[] {
  const end = (h: HistoryEntry) => (h.current || (h.from && !h.to) ? '9999-12' : h.to || '');
  return history.sort((a, b) => end(b).localeCompare(end(a)) || (b.from || '').localeCompare(a.from || ''));
}

/** Build clean answers from the posted form. Unknown fields are ignored. */
export function parseApplicationForm(form: FormData): ApplicationAnswers {
  const get = (key: string) => clean(form.get(key), key);
  const history: HistoryEntry[] = [];
  for (let i = 0; i < MAX_HISTORY; i++) {
    const entry: HistoryEntry = {
      kind: oneOf(clean(form.get(`history.${i}.kind`), 'kind'), [...HISTORY_KINDS]) || 'job',
      organisation: clean(form.get(`history.${i}.organisation`), 'organisation'),
      role: clean(form.get(`history.${i}.role`), 'role'),
      from: month(clean(form.get(`history.${i}.from`), 'from')),
      to: month(clean(form.get(`history.${i}.to`), 'to')),
      current: form.get(`history.${i}.current`) === 'on',
      with_children: form.get(`history.${i}.with_children`) === 'on',
      reason_leaving: clean(form.get(`history.${i}.reason_leaving`), 'reason_leaving'),
      summary: clean(form.get(`history.${i}.summary`), 'summary'),
    };
    if (entry.organisation || entry.role || entry.from) history.push(entry);
  }
  sortHistory(history);
  const qualifications: Qualification[] = [];
  for (let i = 0; i < MAX_QUALIFICATIONS; i++) {
    const q = {
      title: clean(form.get(`qualifications.${i}.title`), 'title'),
      provider: clean(form.get(`qualifications.${i}.provider`), 'provider'),
      level: clean(form.get(`qualifications.${i}.level`), 'level'),
      achieved: month(clean(form.get(`qualifications.${i}.achieved`), 'achieved')),
    };
    if (q.title) qualifications.push(q);
  }
  const referees: Referee[] = [];
  for (let i = 0; i < REFEREES; i++) {
    referees.push({
      kind: oneOf(clean(form.get(`referees.${i}.kind`), 'kind'), [...REFEREE_KINDS]) || 'employer',
      name: clean(form.get(`referees.${i}.name`), 'name'),
      email: clean(form.get(`referees.${i}.email`), 'email').toLowerCase(),
      organisation: clean(form.get(`referees.${i}.organisation`), 'organisation'),
      relationship: clean(form.get(`referees.${i}.relationship`), 'relationship'),
      contact_before_offer: oneOf(clean(form.get(`referees.${i}.contact_before_offer`), 'contact_before_offer'), ['yes', 'no']),
    });
  }
  const dob = get('date_of_birth');
  return {
    phone: get('phone'),
    address_line1: get('address_line1'),
    address_line2: get('address_line2'),
    town: get('town'),
    postcode: get('postcode').toUpperCase(),
    date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : '',
    emergency_name: get('emergency_name'),
    emergency_relationship: get('emergency_relationship'),
    emergency_phone: get('emergency_phone'),
    right_to_work: oneOf(get('right_to_work'), ['yes', 'no']),
    driving_licence: oneOf(get('driving_licence'), ['full', 'provisional', 'none']),
    days: form.getAll('days').filter((d): d is string => typeof d === 'string' && (DAYS as readonly string[]).includes(d)),
    availability_notes: get('availability_notes'),
    history,
    gaps: get('gaps'),
    qualifications,
    referees,
    statement: get('statement'),
    referees_consent: form.get('referees_consent') === 'on',
    confirm_true: form.get('confirm_true') === 'on',
    confirm_checks: form.get('confirm_checks') === 'on',
  };
}

const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const monthName = (index: number) =>
  new Date(Date.UTC(Math.floor(index / 12), index % 12, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Gaps of 3 months or more between roles, or since the most recent one ended. */
export function findGaps(history: HistoryEntry[], today = new Date()): string[] {
  const now = today.getUTCFullYear() * 12 + today.getUTCMonth();
  const spans = history
    .filter((h) => h.from)
    .map((h) => ({ start: monthIndex(h.from), end: h.current || !h.to ? now : monthIndex(h.to) }))
    .sort((a, b) => a.start - b.start);
  const gaps: string[] = [];
  let coveredUntil: number | null = null;
  for (const span of spans) {
    if (coveredUntil !== null && span.start - coveredUntil > GAP_MONTHS) {
      gaps.push(`${monthName(coveredUntil)} to ${monthName(span.start)}`);
    }
    coveredUntil = coveredUntil === null ? span.end : Math.max(coveredUntil, span.end);
  }
  if (coveredUntil !== null && now - coveredUntil > GAP_MONTHS) gaps.push(`${monthName(coveredUntil)} to now`);
  return gaps;
}

/** Everything still missing before the form can be submitted. Empty = ready. */
export function submitProblems(a: ApplicationAnswers, today = new Date()): string[] {
  const problems: string[] = [];
  if (!a.phone) problems.push('Your phone number');
  if (!a.address_line1 || !a.town || !a.postcode) problems.push('Your address');
  if (!a.date_of_birth) problems.push('Your date of birth');
  if (!a.emergency_name || !a.emergency_phone) problems.push('An emergency contact');
  if (!a.right_to_work) problems.push('Whether you have the right to work in the UK');
  if (!a.history?.length) problems.push('Your employment, education or volunteering history');
  for (const [i, h] of (a.history ?? []).entries()) {
    if (!h.organisation || !h.role || !h.from || (!h.current && !h.to)) {
      problems.push(`History entry ${i + 1}: organisation, role and dates`);
    } else if (!h.current && h.to < h.from) {
      problems.push(`History entry ${i + 1}: the end date is before the start date`);
    }
  }
  const gaps = findGaps(a.history ?? [], today);
  if (gaps.length && (a.gaps ?? '').length < 10) {
    problems.push(`An explanation of the gaps in your history (${gaps.join('; ')})`);
  }
  const referees = (a.referees ?? []).filter((r) => r.name || r.email);
  if (referees.length < REFEREES || referees.some((r) => !r.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email))) {
    problems.push('Two referees with names and email addresses');
  }
  if (!a.referees_consent) problems.push('Your agreement to us contacting your referees');
  if (!a.statement || a.statement.length < 50) problems.push('Your personal statement (at least a few sentences)');
  if (!a.confirm_true || !a.confirm_checks) problems.push('The two confirmations at the end');
  return problems;
}
