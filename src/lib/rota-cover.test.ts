import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverCandidates, gapPosition, type CoverShift } from './rota-cover.ts';

const people = [
  { id: 'a', first_name: 'Amy', last_name: 'One' },
  { id: 'b', first_name: 'Ben', last_name: 'Two' },
  { id: 'c', first_name: 'Cat', last_name: 'Three' },
  { id: 'd', first_name: 'Dan', last_name: 'Four' },
  { id: 'e', first_name: 'Eve', last_name: 'Five' },
];
const s = (o: Partial<CoverShift> & { id: string }): CoverShift => ({
  shift_date: '2026-12-09', starts_at: '15:15:00', ends_at: '17:30:00', site_id: 'x', person_id: null, ...o,
});

test('only free staff, best placed first', () => {
  const gap = s({ id: 'gap' });
  const week = [
    gap,
    s({ id: '1', person_id: 'a', starts_at: '16:00:00', ends_at: '18:00:00' }), // clashes
    s({ id: '2', person_id: 'b', starts_at: '07:30:00', ends_at: '08:45:00' }), // same school, morning
    s({ id: '3', person_id: 'c', site_id: 'y', starts_at: '12:00:00', ends_at: '13:00:00' }), // elsewhere
    s({ id: '4', person_id: 'd', starts_at: '07:30:00', ends_at: '08:45:00' }), // on leave that day
  ];
  const list = coverCandidates(gap, week, people, new Set(['4']));
  assert.deepEqual(list.map((c) => [c.person.id, c.tag]), [['b', 'here'], ['c', 'working'], ['e', 'free']]);
});

test('the person already on the shift is left out, and back-to-back is fine', () => {
  const shift = s({ id: 'x1', person_id: 'a' });
  const week = [shift, s({ id: 'x2', person_id: 'b', starts_at: '17:30:00', ends_at: '18:00:00' })];
  const ids = coverCandidates(shift, week, people, new Set()).map((c) => c.person.id);
  assert.ok(!ids.includes('a'));
  assert.ok(ids.includes('b'));
});

test('gap position steps through in date and time order', () => {
  const gaps = [
    { id: 'g3', shift_date: '2026-12-10', starts_at: '07:00' },
    { id: 'g1', shift_date: '2026-12-09', starts_at: '07:00' },
    { id: 'g2', shift_date: '2026-12-09', starts_at: '15:00' },
  ];
  const p = gapPosition(gaps, 'g2');
  assert.equal(p.index, 1);
  assert.equal(p.total, 3);
  assert.equal(p.prev?.id, 'g1');
  assert.equal(p.next?.id, 'g3');
  assert.equal(gapPosition(gaps, 'nope').index, -1);
});
