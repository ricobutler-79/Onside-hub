import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averageScore, cleanSelfAssessment, ratingsFromForm, scoreTally, staffStandards, standardTitle } from './staff-observation.ts';

test('every session type has eight standards with unique keys the database accepts', () => {
  for (const list of Object.values(staffStandards)) {
    assert.equal(list.length, 8);
    assert.equal(new Set(list.map((s) => s.key)).size, 8);
    for (const s of list) {
      assert.match(s.key, /^[a-z_]{1,30}$/);
      assert.ok(s.seen.length >= 3);
    }
  }
});

test('scores, ticks and notes are read from the form, and anything unknown is dropped', () => {
  const form = new FormData();
  form.set('score.safety', '4');
  form.append('seen.safety', 'Headcounts');
  form.append('seen.safety', 'Not one of ours');
  form.set('score.voice', 'ns');
  form.set('score.plan', '9');
  form.set('note.plan', '  Good pace  ');
  form.set('score.made_up', '3');
  assert.deepEqual(ratingsFromForm(form, 'schools'), {
    safety: { score: 4, seen: ['Headcounts'], note: '' },
    voice: { score: 'ns', seen: [], note: '' },
    plan: { seen: [], note: 'Good pace' },
  });
});

test('nothing has to be scored: blanks count as not seen', () => {
  const ratings = { safety: { score: 4 as const }, voice: { score: 3 as const }, plan: { score: 'ns' as const } };
  assert.deepEqual(scoreTally(ratings, 'schools'), { 4: 1, 3: 1, 2: 0, 1: 0, ns: 6 });
  assert.equal(averageScore(ratings, 'schools'), 3.5);
  assert.equal(averageScore({}, 'wraparound'), null);
  assert.deepEqual(scoreTally(null, 'wraparound'), { 4: 0, 3: 0, 2: 0, 1: 0, ns: 8 });
});

test('a self-assessment keeps to this session type’s standards', () => {
  assert.deepEqual(cleanSelfAssessment('schools', ['voice', 'voice', 'nope', 'plan'], 'plan'), { strengths: ['voice'], improve: 'plan', tooMany: false });
  assert.equal(cleanSelfAssessment('schools', ['voice', 'plan', 'safety', 'adapt'], undefined).tooMany, true);
  assert.equal(standardTitle('wraparound', 'care'), 'Food, allergies and hygiene');
  assert.equal(standardTitle('wraparound', 'voice'), null);
});
