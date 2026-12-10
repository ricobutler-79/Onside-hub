/**
 * The new starter journey, as HR sees it: which milestones an applicant has reached, whose move
 * it is, and whether they have gone quiet. Works from the dates and counts returned by the
 * database function recruitment_journey(); it never sees a form or a file.
 */
export type JourneyRow = {
  application_id: string;
  outcome: 'active' | 'hired';
  invited_at: string | null;
  opened_at: string | null;
  form_status: 'draft' | 'submitted' | 'changes_requested' | 'accepted' | null;
  form_submitted_at: string | null;
  form_accepted_at: string | null;
  files_waiting: number;
  files_accepted: number;
  files_returned: number;
  kinds_sent: string[];
  first_file_at: string | null;
  to_sign: number;
  signed: number;
  cleared_at: string | null;
  last_activity_at: string | null;
  last_nudged_at: string | null;
};

export const JOURNEY_STEPS = ['Invited', 'Opened', 'Form sent', 'CV sent', 'Signed', 'Cleared'] as const;

/** Files every applicant is asked for (qualifications are optional). ID and right to work are done through
 *  Zinc, never uploaded to us. */
const ESSENTIAL_FILES = ['cv'];

/** Days with no activity before an applicant we are waiting on counts as stuck. */
export const STUCK_DAYS = 5;
/** Leave at least this long between reminders to the same person. */
export const NUDGE_GAP_HOURS = 24;

const sentAllFiles = (row: JourneyRow) => ESSENTIAL_FILES.every((kind) => row.kinds_sent.includes(kind));

/** One flag per JOURNEY_STEPS entry: has this milestone been reached? */
export function journeySteps(row: JourneyRow): boolean[] {
  const formSent = row.form_status === 'submitted' || row.form_status === 'accepted';
  return [
    Boolean(row.invited_at),
    Boolean(row.opened_at),
    formSent,
    sentAllFiles(row),
    row.signed > 0 && row.to_sign === 0,
    Boolean(row.cleared_at),
  ];
}

/** Whose move it is, and what the move is. `null` once they are cleared to start. */
export function nextMove(row: JourneyRow): { who: 'us' | 'them'; text: string } | null {
  if (row.cleared_at) return null;
  if (!row.invited_at) return { who: 'us', text: 'Send them the application form' };
  if (row.form_status === 'draft') return { who: 'them', text: row.opened_at ? 'Finish the application form' : 'Open the invitation' };
  if (row.form_status === 'changes_requested') return { who: 'them', text: 'Update the application form' };
  if (row.form_status === 'submitted') return { who: 'us', text: 'Review their application form' };
  if (row.files_waiting > 0) return { who: 'us', text: `Check ${row.files_waiting} file${row.files_waiting === 1 ? '' : 's'} they sent` };
  if (row.files_returned > 0 && !sentAllFiles(row)) return { who: 'them', text: 'Send a clearer copy of a file' };
  if (!sentAllFiles(row)) return { who: 'them', text: 'Send their CV' };
  if (row.to_sign > 0) return { who: 'them', text: `Sign ${row.to_sign} document${row.to_sign === 1 ? '' : 's'}` };
  return { who: 'us', text: 'Finish their checks and clear them to start' };
}

const DAY = 86_400_000;
const daysBetween = (from: string, to: string | number) =>
  Math.floor(((typeof to === 'number' ? to : Date.parse(to)) - Date.parse(from)) / DAY);

/** Whole days since anything last happened on this application. */
export function idleDays(row: JourneyRow, now: number): number {
  return row.last_activity_at ? Math.max(0, daysBetween(row.last_activity_at, now)) : 0;
}

/** Waiting on the applicant, and quiet for STUCK_DAYS or more. */
export function isStuck(row: JourneyRow, now: number): boolean {
  return row.outcome === 'active' && nextMove(row)?.who === 'them' && idleDays(row, now) >= STUCK_DAYS;
}

/** A reminder is allowed if none has gone in the last NUDGE_GAP_HOURS. */
export function canNudge(row: JourneyRow, now: number): boolean {
  return !row.last_nudged_at || now - Date.parse(row.last_nudged_at) >= NUDGE_GAP_HOURS * 3_600_000;
}

/** Average whole days between two milestones, over the applications that have reached both. */
export function averageDays(rows: JourneyRow[], from: keyof JourneyRow, to: keyof JourneyRow): number | null {
  const spans = rows.flatMap((row) => {
    const a = row[from], b = row[to];
    return typeof a === 'string' && typeof b === 'string' && Date.parse(b) >= Date.parse(a) ? [(Date.parse(b) - Date.parse(a)) / DAY] : [];
  });
  return spans.length ? Math.round((spans.reduce((sum, days) => sum + days, 0) / spans.length) * 10) / 10 : null;
}
