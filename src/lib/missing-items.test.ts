import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingItems, type MissingInput } from './missing-items.ts';

const base: MissingInput = { formStatus: 'accepted', formDoneElsewhere: false, files: [], refereeCount: 2, hasDeclaration: true, toSign: 0 };
const keys = (i: Partial<MissingInput>) => missingItems({ ...base, ...i }).map((x) => x.key);

test('asks for each essential file not sent, and a clearer copy of a returned one', () => {
  assert.deepEqual(keys({ files: [{ kind: 'cv', review_status: 'accepted' }, { kind: 'identity', review_status: 'returned' }] }),
    ['file_identity', 'file_right_to_work']);
  assert.match(missingItems({ ...base, files: [{ kind: 'identity', review_status: 'returned' }] }).find((x) => x.key === 'file_identity')?.text ?? '', /clearer/);
});

test('files and declaration need a form here; referees and signing do not', () => {
  assert.deepEqual(keys({ formStatus: null, formDoneElsewhere: true, hasDeclaration: false, refereeCount: 0, toSign: 2 }), ['referees', 'sign']);
});

test('referees are only chased once the form is in', () => {
  assert.deepEqual(keys({ formStatus: 'draft', refereeCount: 0, files: [{ kind: 'cv', review_status: 'waiting' }, { kind: 'identity', review_status: 'waiting' }, { kind: 'right_to_work', review_status: 'waiting' }] }), ['form']);
  assert.match(missingItems({ ...base, refereeCount: 1 }).find((x) => x.key === 'referees')?.text ?? '', /one more referee/);
});

test('hidden facts (null) are never asked for', () => {
  assert.deepEqual(keys({ hasDeclaration: null, toSign: null, files: [{ kind: 'cv', review_status: 'accepted' }, { kind: 'identity', review_status: 'accepted' }, { kind: 'right_to_work', review_status: 'accepted' }] }), []);
});
