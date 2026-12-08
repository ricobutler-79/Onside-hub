// The employment policies every new starter reads and signs. HR uploads each one as a PDF under
// Contracts & policies; the application page then shows, per candidate, which are sent and signed.
export const STARTER_POLICIES = ['Code of Conduct', 'Deductions from Pay', 'Restrictive Covenant', 'Employee Handbook'] as const;

const plain = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The uploaded policy for a starter-policy name: same title, ignoring case and punctuation. Newest version wins. */
export function findPolicy<T extends { title: string; version: number }>(name: string, templates: T[]): T | undefined {
  return templates.filter((t) => plain(t.title) === plain(name)).sort((a, b) => b.version - a.version)[0];
}

export type PolicyState = 'missing' | 'ready' | 'sent' | 'signed';

/** Where one policy stands for one person, from the requests already sent to them. */
export function policyState(
  name: string,
  hasTemplate: boolean,
  requests: { title: string; status: string }[],
): PolicyState {
  const mine = requests.filter((r) => plain(r.title) === plain(name));
  if (mine.some((r) => r.status === 'completed')) return 'signed';
  if (mine.some((r) => r.status === 'awaiting_employee' || r.status === 'awaiting_employer')) return 'sent';
  return hasTemplate ? 'ready' : 'missing';
}
