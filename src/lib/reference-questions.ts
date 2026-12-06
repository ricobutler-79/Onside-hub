// The questions referees answer. Used by the public referee form and to show
// answers to staff. Wording follows common safer-recruitment practice; review
// it against your own recruitment policy.

export type ReferenceQuestion = {
  key: string;
  label: string;
  kind: 'text' | 'long' | 'yesno';
  required: boolean;
};

export const referenceQuestions: readonly ReferenceQuestion[] = [
  { key: 'referee_position', label: 'Your job title', kind: 'text', required: true },
  { key: 'relationship', label: 'How do you know the applicant, and for how long?', kind: 'long', required: true },
  { key: 'dates_employed', label: 'Dates of employment or involvement (from – to)', kind: 'text', required: true },
  { key: 'role_and_duties', label: 'Their role and main duties', kind: 'long', required: true },
  { key: 'reason_for_leaving', label: 'Reason for leaving (if known)', kind: 'text', required: false },
  { key: 'suitability', label: 'How suitable are they for working with children?', kind: 'long', required: true },
  {
    key: 'safeguarding_concerns',
    label: 'Are you aware of any allegations, concerns or disciplinary action relating to the safety and welfare of children, including any that were found to be unsubstantiated, unfounded or false?',
    kind: 'yesno',
    required: true,
  },
  { key: 'safeguarding_details', label: 'If yes, please give details', kind: 'long', required: false },
  { key: 'would_reemploy', label: 'Would you employ them again?', kind: 'yesno', required: true },
  { key: 'other_comments', label: 'Anything else we should know?', kind: 'long', required: false },
  { key: 'confirmation', label: 'Your full name, confirming this reference is accurate', kind: 'text', required: true },
];
