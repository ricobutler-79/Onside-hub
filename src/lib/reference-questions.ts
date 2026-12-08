// The questions referees answer. Used by the public referee form and to show
// answers to staff. Wording follows common safer-recruitment practice; review
// it against your own recruitment policy.
//
// Answers are stored as plain text against the referee request, keyed by `key`. Keys must
// never be renamed or reused: references already received would stop showing.

export type ReferenceQuestion = {
  key: string;
  label: string;
  /** Extra guidance shown under the question. */
  hint?: string;
  kind: 'text' | 'long' | 'yesno' | 'rating';
  required: boolean;
  group: ReferenceGroup;
};

export const REFERENCE_GROUPS = ['you', 'role', 'skills', 'safeguarding', 'declaration'] as const;
export type ReferenceGroup = (typeof REFERENCE_GROUPS)[number];

export const referenceGroupLabels: Record<ReferenceGroup, { title: string; intro?: string }> = {
  you: { title: 'About you' },
  role: { title: 'How you know them' },
  skills: { title: 'Their skills and qualities', intro: 'From what you have seen yourself. Choose “Can’t say” if you haven’t seen it.' },
  safeguarding: {
    title: 'Working with children',
    intro: 'This role involves working with children, so we ask every referee these questions. Please answer fully and honestly.',
  },
  declaration: { title: 'Confirm' },
};

/** Stored exactly as shown, so a reference reads the same years later. */
export const RATINGS = ['Excellent', 'Good', 'Satisfactory', 'Poor', 'Can’t say'] as const;

export const referenceQuestions: readonly ReferenceQuestion[] = [
  { key: 'referee_position', group: 'you', label: 'Your job title', kind: 'text', required: true },

  { key: 'relationship', group: 'role', label: 'How do you know the applicant, and for how long?', kind: 'long', required: true },
  { key: 'dates_employed', group: 'role', label: 'Dates of employment or involvement (from – to)', kind: 'text', required: true },
  { key: 'role_and_duties', group: 'role', label: 'Their role and main duties', kind: 'long', required: true },
  { key: 'reason_for_leaving', group: 'role', label: 'Reason for leaving (if known)', kind: 'text', required: false },

  { key: 'skill_reliability', group: 'skills', label: 'Reliability, attendance and timekeeping', kind: 'rating', required: true },
  { key: 'skill_with_children', group: 'skills', label: 'Working with children and young people', kind: 'rating', required: true },
  { key: 'skill_teamwork', group: 'skills', label: 'Working as part of a team', kind: 'rating', required: true },
  { key: 'skill_communication', group: 'skills', label: 'Communication with children, parents and colleagues', kind: 'rating', required: true },
  { key: 'skill_initiative', group: 'skills', label: 'Using their initiative and following instructions', kind: 'rating', required: true },
  { key: 'strengths', group: 'skills', label: 'What are their main strengths?', kind: 'long', required: true },
  { key: 'development', group: 'skills', label: 'Is there anything they would need support with?', kind: 'long', required: false },

  { key: 'suitability', group: 'safeguarding', label: 'How suitable are they for working with children?', hint: 'Please say why, with an example if you can.', kind: 'long', required: true },
  {
    key: 'safeguarding_concerns',
    group: 'safeguarding',
    label: 'Are you aware of any allegations, concerns or disciplinary action relating to the safety and welfare of children, including any that were found to be unsubstantiated, unfounded or false?',
    kind: 'yesno',
    required: true,
  },
  { key: 'safeguarding_details', group: 'safeguarding', label: 'If yes, please give details', kind: 'long', required: false },
  { key: 'disciplinary', group: 'safeguarding', label: 'Have they been subject to any other disciplinary action, or left while under investigation?', kind: 'yesno', required: true },
  { key: 'disciplinary_details', group: 'safeguarding', label: 'If yes, please give details', kind: 'long', required: false },
  { key: 'would_reemploy', group: 'safeguarding', label: 'Would you employ them again?', kind: 'yesno', required: true },
  { key: 'other_comments', group: 'safeguarding', label: 'Anything else we should know?', kind: 'long', required: false },

  { key: 'confirmation', group: 'declaration', label: 'Your full name, confirming this reference is accurate', kind: 'text', required: true },
];

/** A "yes" here needs the details box below it filled in. */
export const DETAILS_NEEDED: Record<string, string> = {
  safeguarding_concerns: 'safeguarding_details',
  disciplinary: 'disciplinary_details',
};

/** Clean and check a referee's answers. Returns the answers, or the first problem as a string. */
export function readReference(get: (key: string) => unknown): Record<string, string> | string {
  const answers: Record<string, string> = {};
  for (const question of referenceQuestions) {
    const raw = get(question.key);
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      if (question.required) return `Please answer: ${question.label}`;
      continue;
    }
    if (question.kind === 'yesno' && value !== 'yes' && value !== 'no') return `Please answer yes or no: ${question.label}`;
    if (question.kind === 'rating' && !(RATINGS as readonly string[]).includes(value)) return `Please choose a rating: ${question.label}`;
    answers[question.key] = value.slice(0, question.kind === 'long' ? 3000 : 200);
  }
  for (const [question, details] of Object.entries(DETAILS_NEEDED)) {
    if (answers[question] === 'yes' && !answers[details]) return 'Please give details where you answered yes.';
  }
  return answers;
}

/** Answers HR should look at first: a "yes" to a concern, a "no" to re-employing, or a poor rating. */
export function referenceFlags(response: Record<string, string> | null | undefined): string[] {
  if (!response) return [];
  const flags: string[] = [];
  if (response.safeguarding_concerns === 'yes') flags.push('Safeguarding concern raised');
  if (response.disciplinary === 'yes') flags.push('Disciplinary action or investigation');
  if (response.would_reemploy === 'no') flags.push('Would not employ again');
  const poor = referenceQuestions.filter((q) => q.kind === 'rating' && response[q.key] === 'Poor').length;
  if (poor > 0) flags.push(`${poor} skill${poor === 1 ? '' : 's'} rated poor`);
  return flags;
}
