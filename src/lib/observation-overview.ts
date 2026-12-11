// The Observations overview: one line per member of staff, grouped by what needs doing next.
// Display only; the observations themselves are read under row level security (HR managers and the owner).

export type OverviewStaff = { id: string; first_name: string; last_name: string };
export type OverviewObservation = {
  person_id: string; status: string; context: string; planned_for: string | null; observed_on: string | null;
  self_at: string | null; read_at: string | null; replied_at: string | null; created_at: string;
};

export type OverviewState = 'waiting_self' | 'ready' | 'waiting_read' | 'never' | 'observed';
export type OverviewGroup = 'progress' | 'never' | 'observed';

export const stateLabels: Record<OverviewState, string> = {
  waiting_self: 'Waiting for their self-assessment',
  ready: 'Ready to observe',
  waiting_read: 'Shared, not read yet',
  never: 'Not observed yet',
  observed: 'Up to date',
};

export const groupLabels: Record<OverviewGroup, string> = {
  progress: 'In progress',
  never: 'Not observed yet',
  observed: 'Observed',
};

export type OverviewLine<O extends OverviewObservation = OverviewObservation> = {
  person: OverviewStaff;
  state: OverviewState;
  group: OverviewGroup;
  /** Newest first. */
  observations: O[];
  /** The observation still being worked on, if any. */
  open: O | null;
  /** The most recent shared observation. */
  latest: O | null;
};

const byName = (a: OverviewStaff, b: OverviewStaff) =>
  a.last_name.localeCompare(b.last_name, 'en-GB') || a.first_name.localeCompare(b.first_name, 'en-GB');

export function overviewLines<O extends OverviewObservation>(staff: OverviewStaff[], observations: O[]): OverviewLine<O>[] {
  const byPerson = new Map<string, O[]>();
  for (const o of observations) {
    const list = byPerson.get(o.person_id) ?? [];
    list.push(o);
    byPerson.set(o.person_id, list);
  }
  const lines = staff.map((person): OverviewLine<O> => {
    const list = (byPerson.get(person.id) ?? []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
    const planned = list.find((o) => o.status !== 'shared') ?? null;
    const unread = list.find((o) => o.status === 'shared' && !o.read_at) ?? null;
    const latest = list.find((o) => o.status === 'shared') ?? null;
    const open = planned ?? unread;
    const state: OverviewState = planned ? (planned.self_at ? 'ready' : 'waiting_self')
      : unread ? 'waiting_read'
      : latest ? 'observed' : 'never';
    const group: OverviewGroup = open ? 'progress' : latest ? 'observed' : 'never';
    return { person, state, group, observations: list, open, latest };
  });

  const order: Record<OverviewState, number> = { ready: 0, waiting_self: 1, waiting_read: 2, never: 3, observed: 4 };
  return lines.sort((a, b) => {
    if (order[a.state] !== order[b.state]) return order[a.state] - order[b.state];
    // Observed: the longest since their last observation first, so it's clear who is due next.
    if (a.state === 'observed') {
      const diff = (a.latest?.observed_on ?? '').localeCompare(b.latest?.observed_on ?? '');
      if (diff) return diff;
    }
    return byName(a.person, b.person);
  });
}

export function overviewCounts(lines: OverviewLine[]): Record<OverviewGroup, number> {
  const counts: Record<OverviewGroup, number> = { progress: 0, never: 0, observed: 0 };
  for (const line of lines) counts[line.group] += 1;
  return counts;
}
