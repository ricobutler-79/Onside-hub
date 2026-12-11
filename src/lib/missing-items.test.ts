import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingItems, type MissingInput } from './missing-items.ts';

const base: MissingInput = { formStatus: 'accepted', formDoneElsewhere: false, files: [], refereeCount: 2, toSign: 0 };
const keys = (i: Partial<MissingInput>) => missingItems({ ...base, ...i }).map((x) => x.key);

test('asks for the CV if not sent, and a clearer copy if sent back; never ID or right to work', () => {
  assert.deepEqual(keys({ files: [] }), ['file_cv']);
  assert.match(missingItems({ ...base, files: [{ kind: 'cv', review_status: 'returned' }] }).find((x) => x.key === 'file_cv')?.text ?? '', /clearer/);
  assert.deepEqual(keys({ files: [{ kind: 'cv', review_status: 'accepted' }] }), []);
});

test('old-hub candidates (no form here) can still be asked for files, referees and signing', () => {
  assert.deepEqual(keys({ formStatus: null, formDoneElsewhere: true, refereeCount: 0, toSign: 2 }),
    ['file_cv', 'referees', 'sign']);
  assert.deepEqual(keys({ formStatus: null, formDoneElsewhere: false, refereeCount: 0, toSign: 0 }), []);
});

test('the safeguarding declaration is never asked for', () => {
  assert.deepEqual(keys({ files: [{ kind: 'cv', review_status: 'accepted' }] }), []);
});

test('referees are only chased once the form is in', () => {
  assert.deepEqual(keys({ formStatus: 'draft', refereeCount: 0 }), ['form']);
  assert.match(missingItems({ ...base, refereeCount: 1 }).find((x) => x.key === 'referees')?.text ?? '', /one more referee/);
});

test('hidden facts (null) are never asked for', () => {
  assert.deepEqual(keys({ toSign: null, files: [{ kind: 'cv', review_status: 'accepted' }, { kind: 'identity', review_status: 'accepted' }, { kind: 'right_to_work', review_status: 'accepted' }] }), []);
});

test('documents for checks already verified (e.g. through Zinc) are not asked for', () => {
  assert.deepEqual(keys({ formStatus: null, formDoneElsewhere: true, refereeCount: 0, toSign: 0, verifiedChecks: ['identity', 'right_to_work', 'dbs'] }),
    ['file_cv', 'referees']);
});

test('with a Zinc check sent, ID and right to work are left to Zinc', () => {
  assert.deepEqual(keys({ refereeCount: 2, zincCheck: true }), ['file_cv']);
});
