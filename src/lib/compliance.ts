// The staff passport: is this person fully compliant?
//   Checks:   identity, right to work, DBS (verified)
//   Training: safeguarding (a current KCSIE course), paediatric first aid,
//             allergies and anaphylaxis; food hygiene for wraparound roles only.
// Training is read from the person's qualifications. A course counts while it has not
// expired; one with no dates at all doesn't count (there's nothing to show it was done).
// HR can mark a training item "not required" for one person (passport_exemptions), with a
// reason. The three checks can never be marked not required.

export type PassportKey =
  | 'identity' | 'right_to_work' | 'dbs'
  | 'safeguarding' | 'first_aid' | 'allergy' | 'food_hygiene';

export type PassportItem = {
  key: PassportKey;
  label: string;
  ok: boolean;
  state: 'verified' | 'not_verified' | 'valid' | 'expired' | 'missing' | 'not_required';
  /** Expiry date (valid/expired) or completion date (valid with no expiry). */
  date: string | null;
  /** When a valid course runs out, if it does. */
  expiresOn: string | null;
};

/** Training items HR may mark "not required" for a person. */
export const TRAINING_ITEMS = ['safeguarding', 'first_aid', 'allergy', 'food_hygiene'] as const;
export type TrainingItem = (typeof TRAINING_ITEMS)[number];

/** Categories offered when recording a qualification; only some have an expiry date. */
export const QUALIFICATION_CATEGORIES: { name: string; expires: boolean }[] = [
  { name: 'Safeguarding', expires: true },
  { name: 'First aid', expires: true },
  { name: 'Allergy & anaphylaxis', expires: true },
  { name: 'Food hygiene', expires: true },
  { name: 'Prevent', expires: false },
  { name: 'Teaching & coaching', expires: false },
  { name: 'Other', expires: false },
];
/** True for categories whose courses run out (includes the old hub's "EpiPen"). */
export const categoryExpires = (category: string | null | undefined) =>
  /^(safeguarding|first aid|allergy & anaphylaxis|epipen|food hygiene)$/i.test(category ?? '');

type CheckLike = { type: string; status: string };
type QualificationLike = {
  category: string | null;
  title: string;
  completed_on: string | null;
  expires_on: string | null;
  no_expiry: boolean;
};

const CHECKS: { key: PassportKey; label: string }[] = [
  { key: 'identity', label: 'ID' },
  { key: 'right_to_work', label: 'Right to work' },
  { key: 'dbs', label: 'DBS' },
];

const has = (q: QualificationLike, category: RegExp | null, title: RegExp) =>
  (category !== null && category.test(q.category ?? '')) || title.test(q.title);

const TRAINING: { key: PassportKey; label: string; wraparoundOnly?: boolean; matches: (q: QualificationLike) => boolean }[] = [
  { key: 'safeguarding', label: 'Safeguarding (KCSIE)', matches: (q) => has(q, null, /kcsie|keeping children safe/i) },
  { key: 'first_aid', label: 'Paediatric first aid', matches: (q) => has(q, /^first aid$/i, /paediatric first aid|pediatric first aid/i) },
  { key: 'allergy', label: 'Allergies & anaphylaxis', matches: (q) => has(q, /epipen|allerg|anaphyla/i, /allerg|anaphyla|epipen/i) },
  { key: 'food_hygiene', label: 'Food hygiene', wraparoundOnly: true, matches: (q) => has(q, /^food hygiene$/i, /food (safety|hygiene)/i) },
];

export function staffPassport(
  person: { work_area: string | null },
  checks: CheckLike[],
  qualifications: QualificationLike[],
  today: string,
  notRequired: readonly string[] = [],
): PassportItem[] {
  const items: PassportItem[] = CHECKS.map(({ key, label }) => {
    const ok = checks.some((c) => c.type === key && c.status === 'verified');
    return { key, label, ok, state: ok ? 'verified' : 'not_verified', date: null, expiresOn: null };
  });

  for (const rule of TRAINING) {
    if (rule.wraparoundOnly && person.work_area !== 'wraparound') continue;
    if (notRequired.includes(rule.key)) {
      items.push({ key: rule.key, label: rule.label, ok: true, state: 'not_required', date: null, expiresOn: null });
      continue;
    }
    const found = qualifications.filter(rule.matches);
    const current = found.filter((q) => q.no_expiry || (q.expires_on ? q.expires_on >= today : Boolean(q.completed_on)));
    if (current.length > 0) {
      // Show the one that lasts longest.
      const best = current.find((q) => q.no_expiry)
        ?? [...current].sort((a, b) => (b.expires_on ?? '').localeCompare(a.expires_on ?? ''))[0]!;
      items.push({ key: rule.key, label: rule.label, ok: true, state: 'valid',
        date: best.no_expiry ? null : (best.expires_on ?? best.completed_on), expiresOn: best.no_expiry ? null : best.expires_on });
      continue;
    }
    const lapsed = found.map((q) => q.expires_on).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;
    items.push({ key: rule.key, label: rule.label, ok: false, state: lapsed ? 'expired' : 'missing', date: lapsed, expiresOn: null });
  }
  return items;
}

export const fullyCompliant = (items: PassportItem[]) => items.every((item) => item.ok);

/** Valid training that runs out on or before the given date. */
export const expiringBy = (items: PassportItem[], date: string) =>
  items.filter((item) => item.state === 'valid' && item.expiresOn !== null && item.expiresOn <= date);
