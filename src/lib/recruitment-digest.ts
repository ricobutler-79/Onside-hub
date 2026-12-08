/**
 * The daily recruitment update for HR: for each open applicant, what we need to do and what we
 * are waiting for. Pure functions, so the wording can be tested; the scheduled job
 * (src/app/api/cron/recruitment-digest) fetches the rows and sends the email.
 */
import { idleDays, isStuck, nextMove, type JourneyRow } from './journey.ts';

export type DigestRow = {
  org_id: string;
  org_name: string;
  org_slug: string;
  recipients: string[];
  application_id: string;
  person_name: string;
  role_title: string | null;
  journey: JourneyRow;
  refs_to_review: number;
  refs_waiting: number;
  refs_to_send: number;
  checks_missing: number;
  training_missing: string[];
};

export type DigestApplicant = {
  applicationId: string;
  name: string;
  role: string | null;
  ours: string[];
  theirs: string[];
  stuckDays: number | null;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Everything outstanding for one applicant, split into our moves and what we are waiting on. */
export function digestApplicant(row: DigestRow, now: number): DigestApplicant {
  const ours: string[] = [];
  const theirs: string[] = [];
  const move = nextMove(row.journey);
  if (move) (move.who === 'us' ? ours : theirs).push(move.text);

  if (row.refs_to_send > 0) ours.push(`Send ${plural(row.refs_to_send, 'reference request', 'reference requests')}`);
  if (row.refs_to_review > 0) ours.push(`Review ${plural(row.refs_to_review, 'reference', 'references')} that came back`);
  if (row.refs_waiting > 0) theirs.push(`${plural(row.refs_waiting, 'referee', 'referees')} still to reply`);
  if (row.checks_missing > 0) ours.push(`Verify ${plural(row.checks_missing, 'check', 'checks')} (ID, right to work, DBS)`);
  for (const item of row.training_missing) theirs.push(item.replace(/^Training: /, 'Training to complete: '));

  // "Finish their checks and clear them to start" repeats the lines above when they exist.
  const generic = 'Finish their checks and clear them to start';
  const trimmed = ours.length > 1 ? ours.filter((line) => line !== generic) : ours;

  return {
    applicationId: row.application_id,
    name: row.person_name,
    role: row.role_title,
    ours: trimmed,
    theirs,
    stuckDays: isStuck(row.journey, now) ? idleDays(row.journey, now) : null,
  };
}

export type ClubDigest = { orgName: string; orgSlug: string; recipients: string[]; applicants: DigestApplicant[] };

/** One digest per club that has open applicants and someone to send it to. */
export function buildDigests(rows: DigestRow[], now: number): ClubDigest[] {
  const clubs = new Map<string, ClubDigest>();
  for (const row of rows) {
    if (!clubs.has(row.org_id)) {
      clubs.set(row.org_id, { orgName: row.org_name, orgSlug: row.org_slug, recipients: row.recipients ?? [], applicants: [] });
    }
    clubs.get(row.org_id)!.applicants.push(digestApplicant(row, now));
  }
  return [...clubs.values()].filter((club) => club.recipients.length > 0 && club.applicants.length > 0);
}

/** Subject line: how many applicants, and how many need something from us. */
export function digestSubject(club: ClubDigest): string {
  const needUs = club.applicants.filter((a) => a.ours.length > 0).length;
  const total = plural(club.applicants.length, 'open applicant', 'open applicants');
  return needUs > 0 ? `Recruitment update: ${total}, ${needUs} waiting on us` : `Recruitment update: ${total}, nothing waiting on us`;
}
