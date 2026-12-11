import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ragTally, standards } from './observation.ts';

test('every context has eight standards with unique keys', () => {
  for (const list of Object.values(standards)) {
    assert.equal(list.length, 8);
    assert.equal(new Set(list.map((s) => s.key)).size, 8);
  }
});

test('the tally counts each colour and anything not rated', () => {
  const t = ragTally({ safety: { rag: 'green', note: '' }, planning: { rag: 'red', note: '' } }, 'schools');
  assert.deepEqual(t, { green: 1, amber: 0, red: 1, unrated: 6 });
});
