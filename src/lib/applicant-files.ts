import type { DocumentKind } from '@/lib/types';

/**
 * What an applicant can send from their portal. Must match app.applicant_document().
 * DBS certificates are deliberately not here: the hub records the certificate number and
 * issue date, never a copy from the applicant.
 */
export const APPLICANT_FILE_KINDS = ['cv', 'identity', 'right_to_work', 'qualification'] as const;
export type ApplicantFileKind = (typeof APPLICANT_FILE_KINDS)[number];

export const applicantFileSlots: { kind: ApplicantFileKind; title: string; help: string; many: boolean }[] = [
  { kind: 'cv', title: 'Your CV', help: 'A PDF or a clear photo of each page.', many: false },
  { kind: 'identity', title: 'Photo ID', help: 'Passport photo page or driving licence, all four corners showing.', many: false },
  { kind: 'right_to_work', title: 'Right to work', help: 'UK or Irish passport, or your share code page, or birth certificate with proof of NI number.', many: true },
  { kind: 'qualification', title: 'Qualifications', help: 'Coaching badges, first aid, safeguarding. Add as many as you have.', many: true },
];

export type ApplicantFile = {
  id: string;
  kind: DocumentKind;
  file_name: string;
  uploaded_at: string;
  review_status: 'waiting' | 'accepted' | 'returned';
  review_note: string | null;
};

export const reviewLabels: Record<ApplicantFile['review_status'], { label: string; tone: 'warn' | 'good' | 'bad' }> = {
  waiting: { label: 'Sent, being checked', tone: 'warn' },
  accepted: { label: 'Accepted', tone: 'good' },
  returned: { label: 'Please send again', tone: 'bad' },
};

/** The state of one slot on the applicant's page, from the files sent for it. */
export function slotState(files: ApplicantFile[]): 'empty' | 'waiting' | 'accepted' | 'returned' {
  if (files.some((f) => f.review_status === 'accepted')) return 'accepted';
  if (files.some((f) => f.review_status === 'waiting')) return 'waiting';
  if (files.some((f) => f.review_status === 'returned')) return 'returned';
  return 'empty';
}
