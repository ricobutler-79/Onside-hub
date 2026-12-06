import type { Tone } from './labels';

export type FormStatus = 'draft' | 'submitted' | 'changes_requested' | 'accepted';

/** Wording for an application form's status, as staff and applicants see it. */
export function formStatus(status: FormStatus): { staffLabel: string; applicantLabel: string; tone: Tone } {
  switch (status) {
    case 'draft':
      return { staffLabel: 'Applicant is filling it in', applicantLabel: 'Not sent yet', tone: 'info' };
    case 'submitted':
      return { staffLabel: 'Submitted – needs review', applicantLabel: 'Sent – being reviewed', tone: 'warn' };
    case 'changes_requested':
      return { staffLabel: 'Sent back for changes', applicantLabel: 'Changes needed', tone: 'bad' };
    case 'accepted':
      return { staffLabel: 'Accepted', applicantLabel: 'Received', tone: 'good' };
  }
}
