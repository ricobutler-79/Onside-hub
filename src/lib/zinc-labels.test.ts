import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renewalDueOn, sendBlockedReason, zincIdentityClear } from './zinc-labels.ts';

const done = (requested_at: string, dbs_issued_on: string | null = null) => ({ status: 'completed', requested_at, dbs_issued_on });
const now = new Date('2026-12-10T12:00:00Z');

test('a first check is allowed, a renewal needs an earlier one', () => {
  assert.equal(sendBlockedReason([], false, now), null);
  assert.match(sendBlockedReason([], true, now) ?? '', /no earlier check/);
});

test('a second check is refused while one exists, unless cancelled', () => {
  assert.match(sendBlockedReason([done('2026-11-01T00:00:00Z')], false, now) ?? '', /already has/);
  assert.equal(sendBlockedReason([{ status: 'cancelled', requested_at: '2026-11-01T00:00:00Z', dbs_issued_on: null }], false, now), null);
});

test('renewal is refused while open or not yet due, allowed from six months before three years', () => {
  assert.match(sendBlockedReason([{ status: 'pending', requested_at: '2023-01-01T00:00:00Z', dbs_issued_on: null }], true, now) ?? '', /in progress/);
  assert.match(sendBlockedReason([done('2026-11-01T00:00:00Z')], true, now) ?? '', /isn’t due/);
  assert.equal(sendBlockedReason([done('2023-12-01T00:00:00Z')], true, now), null); // 3 years old
  assert.equal(sendBlockedReason([done('2024-02-01T00:00:00Z')], true, now), null); // inside the six-month window
  assert.match(sendBlockedReason([done('2024-07-01T00:00:00Z')], true, now) ?? '', /isn’t due/);
});

test('the DBS issue date wins over the day the check was sent', () => {
  assert.equal(renewalDueOn(done('2026-01-01T00:00:00Z', '2024-01-15')).toISOString().slice(0, 10), '2026-07-15');
});

test('only the newest live check counts', () => {
  const rows = [done('2022-01-01T00:00:00Z'), done('2026-11-01T00:00:00Z')];
  assert.match(sendBlockedReason(rows, true, now) ?? '', /isn’t due/);
});

test('identity can be recorded from a clear Zinc identity or DBS result, never one needing attention', () => {
  assert.equal(zincIdentityClear([{ type: 'criminal-check', status: 'clear' }]), true);
  assert.equal(zincIdentityClear([{ type: 'identity-check', status: 'clear' }, { type: 'criminal-check', status: 'pending' }]), true);
  assert.equal(zincIdentityClear([{ type: 'criminal-check', status: 'pending' }]), false);
  assert.equal(zincIdentityClear([{ type: 'criminal-check', status: 'clear' }, { type: 'document-check', status: 'consider' }]), false);
  assert.equal(zincIdentityClear([{ type: 'address-check', status: 'clear' }]), false);
});
