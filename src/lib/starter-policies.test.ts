import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findPolicy, policyState } from './starter-policies.ts';

test('findPolicy matches by title, ignoring case and punctuation, newest version first', () => {
  const templates = [
    { title: 'code of conduct', version: 1 },
    { title: 'Code of Conduct.', version: 2 },
    { title: 'Employee Handbook 2026', version: 1 },
  ];
  assert.equal(findPolicy('Code of Conduct', templates)?.version, 2);
  assert.equal(findPolicy('Employee Handbook', templates), undefined);
});

test('policyState: signed beats sent, withdrawn or declined can be sent again', () => {
  assert.equal(policyState('Code of Conduct', false, []), 'missing');
  assert.equal(policyState('Code of Conduct', true, []), 'ready');
  assert.equal(policyState('Code of Conduct', true, [{ title: 'Code of Conduct', status: 'awaiting_employee' }]), 'sent');
  assert.equal(policyState('Code of Conduct', true, [{ title: 'Code of Conduct', status: 'voided' }]), 'ready');
  assert.equal(policyState('Code of Conduct', true, [
    { title: 'Code of Conduct', status: 'voided' }, { title: 'code of conduct', status: 'completed' },
  ]), 'signed');
});

test('policyState: a policy waiting for HR to countersign says so', () => {
  assert.equal(policyState('Restrictive Covenant', true, [{ title: 'Restrictive Covenant', status: 'awaiting_employer' }]), 'countersign');
  assert.equal(policyState('Restrictive Covenant', true, [
    { title: 'Restrictive Covenant', status: 'awaiting_employer' }, { title: 'Restrictive Covenant', status: 'completed' },
  ]), 'signed');
});
