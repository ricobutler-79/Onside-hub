// The employment policies every new starter reads and signs. HR adds each one under Contracts & policies,
// either as a PDF upload or as Onside's built-in text (the Employee Handbook and the Restrictive
// Covenant Guidance); the application page then shows, per candidate, which are sent and signed.
export const STARTER_POLICIES = [
  'Code of Conduct',
  'Deductions from Pay',
  'Restrictive Covenant',
  'Restrictive Covenant Guidance',
  'Employee Handbook',
] as const;

const plain = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The uploaded policy for a starter-policy name: same title, ignoring case and punctuation. Newest version wins. */
export function findPolicy<T extends { title: string; version: number }>(name: string, templates: T[]): T | undefined {
  return templates.filter((t) => plain(t.title) === plain(name)).sort((a, b) => b.version - a.version)[0];
}

export type PolicyState = 'missing' | 'ready' | 'sent' | 'countersign' | 'signed';

/** Where one policy stands for one person, from the requests already sent to them. */
export function policyState(
  name: string,
  hasTemplate: boolean,
  requests: { title: string; status: string }[],
): PolicyState {
  const mine = requests.filter((r) => plain(r.title) === plain(name));
  if (mine.some((r) => r.status === 'completed')) return 'signed';
  if (mine.some((r) => r.status === 'awaiting_employer')) return 'countersign';   // the employee has signed; HR countersigns
  if (mine.some((r) => r.status === 'awaiting_employee')) return 'sent';
  return hasTemplate ? 'ready' : 'missing';
}
