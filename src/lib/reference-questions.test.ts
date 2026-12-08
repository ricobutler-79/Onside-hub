import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readReference, referenceFlags, referenceQuestions } from './reference-questions.ts';

const full: Record<string, string> = {
  referee_position: 'Head of PE', relationship: 'Line manager for two years', dates_employed: '2024 to 2026', role_and_duties: 'Ran lunchtime clubs',
  skill_reliability: 'Excellent', skill_with_children: 'Good', skill_teamwork: 'Good', skill_communication: 'Satisfactory', skill_initiative: 'Can’t say',
  strengths: 'Calm and organised', suitability: 'Very suitable', safeguarding_concerns: 'no', disciplinary: 'no', would_reemploy: 'yes', confirmation: 'Pat Referee',
};
const read = (answers: Record<string, string>) => readReference((key) => answers[key]);

test('a complete reference is accepted and trimmed', () => {
  const result = read({ ...full, strengths: '  Calm and organised  ' });
  assert.equal(typeof result, 'object');
  assert.equal((result as Record<string, string>).strengths, 'Calm and organised');
});

test('required questions, ratings and yes/no answers are checked', () => {
  assert.match(read({ ...full, strengths: '' }) as string, /main strengths/);
  assert.match(read({ ...full, skill_teamwork: 'Brilliant' }) as string, /choose a rating/);
  assert.match(read({ ...full, would_reemploy: 'maybe' }) as string, /yes or no/);
});

test('a yes to a concern needs details', () => {
  assert.equal(read({ ...full, safeguarding_concerns: 'yes' }), 'Please give details where you answered yes.');
  assert.equal(read({ ...full, disciplinary: 'yes' }), 'Please give details where you answered yes.');
  assert.equal(typeof read({ ...full, safeguarding_concerns: 'yes', safeguarding_details: 'A complaint in 2025, not upheld.' }), 'object');
});

test('flags pick out what HR should read first', () => {
  assert.deepEqual(referenceFlags(full), []);
  assert.deepEqual(
    referenceFlags({ ...full, safeguarding_concerns: 'yes', would_reemploy: 'no', skill_teamwork: 'Poor', skill_initiative: 'Poor' }),
    ['Safeguarding concern raised', 'Would not employ again', '2 skills rated poor'],
  );
  assert.deepEqual(referenceFlags(null), []);
});

test('question keys are unique', () => {
  const keys = referenceQuestions.map((q) => q.key);
  assert.equal(new Set(keys).size, keys.length);
});
