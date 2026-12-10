// Plain-English wording for Zinc's statuses (from the Zinc Partner API docs).
import type { Tone } from './labels';

export type ScreeningRow = {
  id: string;
  provider_request_id: string | null;
  package_name: string;
  status: string | null;
  status_v2: string | null;
  result: 'clear' | 'consider' | null;
  checks: { type: string; status: string }[];
  report_url: string | null;
  dbs_certificate_number: string | null;
  dbs_issued_on: string | null;
  dbs_level: string | null;
  requested_at: string;
  last_synced_at: string | null;
};

type ScreeningState = Pick<ScreeningRow, 'provider_request_id' | 'result' | 'status' | 'status_v2'>;

export function describeScreening(row: ScreeningState): { label: string; tone: Tone } {
  if (!row.provider_request_id) return { label: 'Not confirmed by Zinc', tone: 'warn' };
  if (row.result === 'consider') return { label: 'Consider – review the report', tone: 'bad' };
  switch (row.status_v2 ?? row.status) {
    case 'requested':
    case 'pending':
      return { label: 'Sent to candidate', tone: 'info' };
    case 'awaiting-candidate':
      return { label: 'Waiting for the candidate', tone: 'info' };
    case 'paused':
      return { label: 'Paused', tone: 'warn' };
    case 'attention-needed':
    case 'action-required':
      return { label: 'Needs attention in Zinc', tone: 'bad' };
    case 'in-progress':
    case 'partially-completed':
      return { label: 'In progress', tone: 'info' };
    case 'ready-for-review':
      return { label: 'Ready for review', tone: 'warn' };
    case 'all-clear':
    case 'completed':
      return { label: 'All clear', tone: 'good' };
    case 'reviewed':
      return { label: 'Reviewed', tone: 'good' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral' };
    default:
      return { label: 'Sent', tone: 'info' };
  }
}

export function isOpenScreening(row: Pick<ScreeningRow, 'status'>): boolean {
  return !['completed', 'reviewed', 'cancelled'].includes(row.status ?? 'pending');
}

const checkNames: Record<string, string> = {
  'criminal-check': 'Criminal record (DBS)',
  'right-to-work-check': 'Right to work',
  'address-check': 'Address',
  'reference-check': 'References',
  'education-check': 'Education',
  'document-check': 'Documents',
  'sanctions-check': 'Sanctions',
  'adverse-media-check': 'Adverse media',
};

export function zincCheckName(type: string): string {
  return checkNames[type] ?? type.replace(/-check$/, '').replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

// Zinc checks that confirm who someone is. A DBS check can only be issued after the applicant's identity documents
// are verified, so a clear criminal record check counts too.
const IDENTITY_CHECKS = ['identity-check', 'id-check', 'document-check', 'criminal-check'];

/** Zinc has returned a clear identity result (and nothing identity-related needing attention). HR still records it. */
export function zincIdentityClear(checks: { type: string; status: string }[]): boolean {
  const id = checks.filter((c) => IDENTITY_CHECKS.includes(c.type));
  return id.length > 0 && id.some((c) => c.status === 'clear') && !id.some((c) => zincCheckTone(c.status) === 'bad');
}

export function zincCheckTone(status: string): Tone {
  if (status === 'consider' || status === 'attention-needed' || status === 'action-required') return 'bad';
  if (['clear', 'all-clear', 'completed', 'reviewed'].includes(status)) return 'good';
  return 'info';
}

// Renewals. The package is "every 3 years", so a finished check can be renewed once it is within six months of that.
export const RENEWAL_MONTHS = 36;
export const RENEWAL_NOTICE_MONTHS = 6;

type RenewalRow = Pick<ScreeningRow, 'status' | 'dbs_issued_on' | 'requested_at'>;

function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

/** The newest check that wasn't cancelled (rows can come in any order). */
export function latestLiveScreening<T extends RenewalRow>(rows: T[]): T | null {
  const live = rows.filter((r) => r.status !== 'cancelled');
  live.sort((a, b) => b.requested_at.localeCompare(a.requested_at));
  return live[0] ?? null;
}

/** The day this check reaches its renewal point (the DBS issue date if Zinc gave one, else when it was sent). */
export function renewalDueOn(row: RenewalRow): Date {
  return addMonths(new Date(row.dbs_issued_on ?? row.requested_at), RENEWAL_MONTHS - RENEWAL_NOTICE_MONTHS);
}

/** Why a new Zinc check can't be sent for this person, or null if it can. */
export function sendBlockedReason(rows: RenewalRow[], renewal: boolean, now: Date = new Date()): string | null {
  const latest = latestLiveScreening(rows);
  if (!latest) return renewal ? 'There is no earlier check to renew. Send a first check instead.' : null;
  if (!renewal) return 'This person already has a Zinc background check, so another wasn’t sent.';
  if (isOpenScreening(latest)) return 'A background check is still in progress, so a renewal wasn’t sent.';
  if (renewalDueOn(latest) > now) return 'The last check isn’t due for renewal yet, so a renewal wasn’t sent.';
  return null;
}
