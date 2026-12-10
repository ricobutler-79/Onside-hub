import { slotState, type ApplicantFile } from './applicant-files.ts';

/**
 * What we can ask a candidate for in one "request missing items" email. Worked out from what the
 * hub already holds, so the email only asks for things that are really missing. The server works
 * the list out again before sending: the form only says which of these keys HR ticked.
 */
export type MissingItem = { key: string; text: string };

export type MissingInput = {
  /** Their application form here, or null when there is none. */
  formStatus: 'draft' | 'submitted' | 'changes_requested' | 'accepted' | null;
  /** No form here because it was completed on the old hub. */
  formDoneElsewhere: boolean;
  files: Pick<ApplicantFile, 'kind' | 'review_status'>[];
  /** Referees we hold for this application. */
  refereeCount: number;
  /** null when the viewer can't see declarations (recruiters): the item is then left out. */
  hasDeclaration: boolean | null;
  /** The database would let them make their declaration now (shortlisted, not yet reviewed). */
  canDeclare: boolean;
  /** Checks already verified (e.g. through Zinc): the matching documents aren't asked for again. */
  verifiedChecks?: string[];
  /** A Zinc background check has been sent: Zinc collects ID and right to work, so we don't ask for them. */
  zincCheck?: boolean;
  /** Documents waiting for their signature; null when the viewer can't see them. */
  toSign: number | null;
};

export const REFEREES_NEEDED = 2;

// Only the CV is asked for. ID and right to work are never uploaded to us: every candidate does them
// through Zinc, which handles the documents more securely than an upload to the hub.
const FILES: { kind: string; name: string; check?: string }[] = [
  { kind: 'cv', name: 'CV' },
];

export function missingItems(input: MissingInput): MissingItem[] {
  const items: MissingItem[] = [];
  const hasForm = input.formStatus !== null;

  if (input.formStatus === 'draft') items.push({ key: 'form', text: 'Finish your application form' });
  if (input.formStatus === 'changes_requested') items.push({ key: 'form', text: 'Update your application form with the changes we asked for' });

  // Everything below is done on their own page. A form still being filled in covers referees, so wait for it.
  const formIn = input.formStatus === 'submitted' || input.formStatus === 'accepted' || (!hasForm && input.formDoneElsewhere);
  if (formIn) {
    for (const f of FILES) {
      // Already vetted (for example through Zinc): no need to ask for the document.
      if (f.check && input.verifiedChecks?.includes(f.check)) continue;
      // Zinc collects ID and right to work from the candidate itself.
      if (f.check && input.zincCheck) continue;
      const state = slotState(input.files.filter((x) => x.kind === f.kind) as ApplicantFile[]);
      if (state === 'empty') items.push({ key: `file_${f.kind}`, text: `Upload your ${f.name}` });
      if (state === 'returned') items.push({ key: `file_${f.kind}`, text: `Upload a clearer copy of your ${f.name}` });
    }
    const short = REFEREES_NEEDED - input.refereeCount;
    if (short > 0) {
      items.push({ key: 'referees', text: `Add ${short === 1 ? 'one more referee' : `${short} referees`}: name, email and how they know you` });
    }
  }
  // The declaration form sits with their application form here.
  if (hasForm && input.canDeclare && input.hasDeclaration === false) {
    items.push({ key: 'declaration', text: 'Complete the safeguarding declaration' });
  }

  if (input.toSign && input.toSign > 0) {
    items.push({ key: 'sign', text: `Sign the ${input.toSign === 1 ? 'document' : `${input.toSign} documents`} waiting for you` });
  }
  return items;
}
