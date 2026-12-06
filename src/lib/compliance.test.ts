// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryExpires, expiringBy, fullyCompliant, staffPassport } from './compliance.ts';

const today = '2026-12-06';
const q = (title: string, category: string | null, completed_on: string | null, expires_on: string | null, no_expiry = false) =>
  ({ title, category, completed_on, expires_on, no_expiry });
const verified = ['identity', 'right_to_work', 'dbs'].map((type) => ({ type, status: 'verified' }));
const training = [
  q('KCSIE 2026 Update for Staff & Volunteers', 'Safeguarding', '2026-09-02', '2027-09-02'),
  q('Level 3 Paediatric First Aid', 'First aid', null, '2028-10-26'),
  q('Allergy and Anaphylaxis Training for Schools', 'EpiPen', '2026-09-02', '2027-09-02'),
];
const state = (items: ReturnType<typeof staffPassport>, key: string) => items.find((i) => i.key === key)?.state;

test('a coach with checks and the three courses is fully compliant', () => {
  const items = staffPassport({ work_area: 'school_coaching' }, verified, training, today);
  assert.equal(items.length, 6);
  assert.ok(fullyCompliant(items));
});

test('wraparound staff also need food hygiene', () => {
  const without = staffPassport({ work_area: 'wraparound' }, verified, training, today);
  assert.equal(state(without, 'food_hygiene'), 'missing');
  assert.ok(!fullyCompliant(without));
  const withFood = staffPassport({ work_area: 'wraparound' }, verified,
    [...training, q('Food Safety & Hygiene Training (Level 2)', 'Food hygiene', '2026-01-01', '2029-01-01')], today);
  assert.ok(fullyCompliant(withFood));
});

test('safeguarding means KCSIE, not other safeguarding courses', () => {
  const items = staffPassport({ work_area: 'school_coaching' }, verified,
    [q('Safeguarding & Child Protection - Full Course', 'Safeguarding', '2026-02-11', null), q('Yes', 'Safeguarding', null, null)], today);
  assert.equal(state(items, 'safeguarding'), 'missing');
});

test('expired and undated courses do not count; basic first aid is not paediatric', () => {
  const items = staffPassport({ work_area: 'school_coaching' }, verified, [
    q('KCSIE 2025', 'Safeguarding', '2025-09-01', '2026-09-01'),
    q('First aid', 'First aid', null, null),
    q('First Aid Basics', 'Other', '2025-03-11', null),
  ], today);
  assert.equal(state(items, 'safeguarding'), 'expired');
  assert.equal(items.find((i) => i.key === 'safeguarding')?.date, '2026-09-01');
  assert.equal(state(items, 'first_aid'), 'missing');
});

test('an unverified check shows as not verified', () => {
  const items = staffPassport({ work_area: null }, [{ type: 'dbs', status: 'needs_action' }], training, today);
  assert.equal(state(items, 'dbs'), 'not_verified');
  assert.equal(state(items, 'identity'), 'not_verified');
});

test('a training item marked not required counts as compliant; checks cannot be waived', () => {
  const items = staffPassport({ work_area: 'non_teaching' }, verified, training.slice(0, 1).concat(training.slice(2)), today, ['first_aid', 'dbs']);
  assert.equal(state(items, 'first_aid'), 'not_required');
  assert.ok(fullyCompliant(items));
  const unverified = staffPassport({ work_area: null }, [], training, today, ['dbs']);
  assert.equal(state(unverified, 'dbs'), 'not_verified');
});

test('finds training that runs out soon', () => {
  const items = staffPassport({ work_area: 'school_coaching' }, verified, training, today);
  assert.deepEqual(expiringBy(items, '2027-02-04').map((i) => i.key), []);
  assert.deepEqual(expiringBy(items, '2027-09-02').map((i) => i.key), ['safeguarding', 'allergy']);
});

test('only some categories expire', () => {
  assert.ok(categoryExpires('First aid') && categoryExpires('EpiPen'));
  assert.ok(!categoryExpires('Teaching & coaching') && !categoryExpires(null));
});
