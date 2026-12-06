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

export function zincCheckTone(status: string): Tone {
  if (status === 'consider' || status === 'attention-needed' || status === 'action-required') return 'bad';
  if (['clear', 'all-clear', 'completed', 'reviewed'].includes(status)) return 'good';
  return 'info';
}
