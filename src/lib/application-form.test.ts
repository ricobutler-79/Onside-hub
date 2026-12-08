// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findGaps, parseApplicationForm, submitProblems, type HistoryEntry } from './application-form.ts';

const today = new Date(Date.UTC(2026, 11, 6));
const job = (from: string, to: string, current = false): HistoryEntry => ({
  organisation: 'Club', role: 'Coach', from, to, current, with_children: false, reason_leaving: '',
});

test('continuous history has no gaps', () => {
  assert.deepEqual(findGaps([job('2020-01', '2022-06'), job('2022-07', '', true)], today), []);
});
test('gaps under 3 months are ignored', () => {
  assert.deepEqual(findGaps([job('2020-01', '2022-06'), job('2022-09', '', true)], today), []);
});
test('a gap of 3 months or more is flagged', () => {
  assert.deepEqual(findGaps([job('2020-01', '2022-06'), job('2022-11', '', true)], today), ['Jun 2022 to Nov 2022']);
});
test('time since the last role ended is flagged', () => {
  assert.deepEqual(findGaps([job('2020-01', '2025-12')], today), ['Dec 2025 to now']);
});
test('overlapping and out-of-order roles are handled', () => {
  assert.deepEqual(findGaps([job('2023-01', '', true), job('2020-01', '2022-12'), job('2021-01', '2021-06')], today), []);
});

test('parsing trims text and drops invalid values', () => {
  const form = new FormData();
  form.set('phone', '  07700 900000 ');
  form.set('history.0.organisation', 'Club');
  form.set('history.0.role', 'Coach');
  form.set('history.0.from', '2020-01');
  form.set('history.0.current', 'on');
  form.set('history.1.from', 'not-a-month');
  form.set('right_to_work', 'maybe');
  form.append('days', 'monday');
  form.append('days', 'funday');
  const answers = parseApplicationForm(form);
  assert.equal(answers.phone, '07700 900000');
  assert.equal(answers.history?.length, 1);
  assert.equal(answers.right_to_work, '');
  assert.deepEqual(answers.days, ['monday']);
});

test('submitting lists what is missing, including unexplained gaps', () => {
  const answers = { history: [job('2020-01', '2022-06'), job('2022-11', '', true)] };
  const problems = submitProblems(answers, today);
  assert.ok(problems.some((p) => p.startsWith('An explanation of the gaps')));
  assert.ok(problems.includes('Two referees with names and email addresses'));
  assert.ok(problems.includes('Your address'));
  assert.ok(problems.includes('Your agreement to us contacting your referees'));
  assert.ok(!submitProblems({ ...answers, referees_consent: true }, today).includes('Your agreement to us contacting your referees'));
});
