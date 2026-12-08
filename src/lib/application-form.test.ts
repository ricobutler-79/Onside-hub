// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findGaps, parseApplicationForm, sortHistory, submitProblems, type HistoryEntry } from './application-form.ts';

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

test('experience is put in date order, most recent first, with its type', () => {
  const form = new FormData();
  form.set('history.0.kind', 'education'); form.set('history.0.organisation', 'College'); form.set('history.0.role', 'BTEC Sport');
  form.set('history.0.from', '2020-09'); form.set('history.0.to', '2022-07');
  form.set('history.1.kind', 'job'); form.set('history.1.organisation', 'Club'); form.set('history.1.role', 'Coach');
  form.set('history.1.from', '2024-01'); form.set('history.1.current', 'on');
  form.set('history.2.kind', 'nonsense'); form.set('history.2.organisation', 'Cafe'); form.set('history.2.role', 'Barista');
  form.set('history.2.from', '2022-08'); form.set('history.2.to', '2023-12');
  const history = parseApplicationForm(form).history ?? [];
  assert.deepEqual(history.map((h) => h.organisation), ['Club', 'Cafe', 'College']);
  assert.deepEqual(history.map((h) => h.kind), ['job', 'job', 'education']);
  assert.deepEqual(sortHistory([{ ...history[2]!, from: '', to: '' }, history[1]!]).map((h) => h.organisation), ['Cafe', 'College']);
});

test('referees carry their type and qualifications their level', () => {
  const form = new FormData();
  form.set('referees.0.kind', 'teacher'); form.set('referees.0.name', 'Ms Teacher'); form.set('referees.0.email', 'T@School.test');
  form.set('qualifications.0.title', 'FA Level 1'); form.set('qualifications.0.level', 'Pass');
  const answers = parseApplicationForm(form);
  assert.equal(answers.referees?.[0]?.kind, 'teacher');
  assert.equal(answers.referees?.[1]?.kind, 'employer');
  assert.equal(answers.referees?.[0]?.email, 't@school.test');
  assert.equal(answers.qualifications?.[0]?.level, 'Pass');
});
