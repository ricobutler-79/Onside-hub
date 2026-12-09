import test from 'node:test';
import assert from 'node:assert/strict';
import { canRemind, detailsState } from './details-check.ts';

const now = Date.parse('2026-12-09T15:00:00Z');
const check = (invited_at: string | null, confirmed_at: string | null = null) => ({ invited_at, invites: invited_at ? 1 : 0, confirmed_at });

test('detailsState: confirmed wins, then no email, then invited', () => {
  assert.equal(detailsState({ email: 'a@b.test' }, undefined), 'not_invited');
  assert.equal(detailsState({ email: null }, undefined), 'no_email');
  assert.equal(detailsState({ email: 'a@b.test' }, check('2026-12-09T10:00:00Z')), 'invited');
  assert.equal(detailsState({ email: 'a@b.test' }, check('2026-12-09T10:00:00Z', '2026-12-09T11:00:00Z')), 'confirmed');
  assert.equal(detailsState({ email: null }, check(null, '2026-12-09T11:00:00Z')), 'confirmed');
});

test('canRemind: only people invited more than a day ago who have not confirmed', () => {
  assert.equal(canRemind(undefined, now), false);
  assert.equal(canRemind(check('2026-12-09T10:00:00Z'), now), false);
  assert.equal(canRemind(check('2026-12-08T14:59:00Z'), now), true);
  assert.equal(canRemind(check('2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z'), now), false);
});
