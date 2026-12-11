import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overviewCounts, overviewLines, type OverviewObservation } from './observation-overview.ts';

const staff = [
  { id: 'a', first_name: 'Amy', last_name: 'Zed' },
  { id: 'b', first_name: 'Ben', last_name: 'Young' },
  { id: 'c', first_name: 'Cat', last_name: 'Xu' },
  { id: 'd', first_name: 'Dan', last_name: 'Webb' },
  { id: 'e', first_name: 'Eve', last_name: 'Vale' },
];
const obs = (o: Partial<OverviewObservation> & { person_id: string }): OverviewObservation => ({
  status: 'shared', context: 'schools', planned_for: null, observed_on: '2026-10-01',
  self_at: '2026-09-30', read_at: '2026-10-02', replied_at: null, created_at: '2026-09-29T09:00:00Z', ...o,
});

test('groups staff by what needs doing next', () => {
  const lines = overviewLines(staff, [
    obs({ person_id: 'a', observed_on: '2026-11-01' }),
    obs({ person_id: 'b', status: 'planned', self_at: null, observed_on: null, created_at: '2026-12-01T09:00:00Z' }),
    obs({ person_id: 'c', read_at: null }),
    obs({ person_id: 'e', observed_on: '2026-06-01' }),
    obs({ person_id: 'e', status: 'planned', self_at: '2026-12-05', observed_on: null, created_at: '2026-12-04T09:00:00Z' }),
  ]);
  assert.deepEqual(lines.map((l) => [l.person.id, l.state]), [
    ['e', 'ready'], ['b', 'waiting_self'], ['c', 'waiting_read'], ['d', 'never'], ['a', 'observed'],
  ]);
  assert.equal(lines[0]?.latest?.observed_on, '2026-06-01');
  assert.deepEqual(overviewCounts(lines), { progress: 3, never: 1, observed: 1 });
});

test('observed staff: longest since last observation comes first', () => {
  const lines = overviewLines(staff.slice(0, 2), [
    obs({ person_id: 'a', observed_on: '2026-11-01' }),
    obs({ person_id: 'b', observed_on: '2026-03-01' }),
  ]);
  assert.deepEqual(lines.map((l) => l.person.id), ['b', 'a']);
});
