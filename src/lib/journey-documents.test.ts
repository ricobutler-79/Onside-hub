import assert from 'node:assert/strict';
import { test } from 'node:test';
import { employmentContractLine, trainingAgreementLine } from './journey-documents.ts';
import { isTrainingAgreement, missingStarterDocuments, starterDocuments } from './starter-documents.ts';
import { AUTO_FIELDS, fieldLabels, placeholders } from './starter-templates.ts';

const where = { person: '/c/people/p', documents: '/c/documents', request: (id: string) => `/c/people/p/agreements/${id}` };
const hourly = { id: 't1', title: 'Employment contract – hourly', is_active: true };
const salaried = { id: 't2', title: 'Employment contract – salaried', is_active: true };
const training = { id: 't3', title: 'Training Agreement', is_active: true };

test('employment contract line follows the request through signing', () => {
  assert.equal(employmentContractLine([], [], where).state, 'missing');
  assert.equal(employmentContractLine([], [], where).href, '/c/documents');
  const one = employmentContractLine([hourly, training], [], where);
  assert.equal(one.state, 'ready');
  assert.equal(one.href, '/c/people/p?tab=documents&send=t1#agreements');   // the training agreement is not offered as the contract
  assert.equal(employmentContractLine([hourly, salaried], [], where).href, '/c/people/p?tab=documents#agreements');
  assert.equal(employmentContractLine([hourly], [{ id: 'r', title: 'Employment contract – hourly', status: 'awaiting_employee' }], where).state, 'sent');
  const hr = employmentContractLine([hourly], [{ id: 'r', title: 'Employment contract – hourly', status: 'awaiting_employer' }], where);
  assert.equal(hr.state, 'countersign');
  assert.equal(hr.href, '/c/people/p/agreements/r');
  assert.equal(employmentContractLine([hourly], [{ id: 'r', title: 'Employment contract – hourly', status: 'completed' }], where).state, 'signed');
  assert.equal(employmentContractLine([hourly], [{ id: 'r', title: 'Employment contract – hourly', status: 'voided' }], where).state, 'ready');
});

test('a signed training agreement never counts as the employment contract', () => {
  const signedTraining = [{ id: 'r', title: 'Training Agreement', status: 'completed' }];
  assert.equal(employmentContractLine([hourly], signedTraining, where).state, 'ready');
  assert.equal(trainingAgreementLine([training], signedTraining, where)?.state, 'signed');
});

test('the training agreement line only appears when it can be used', () => {
  assert.equal(trainingAgreementLine([hourly], [], where), null);
  assert.equal(trainingAgreementLine([training], [], where)?.state, 'optional');
  assert.equal(trainingAgreementLine([training], [{ id: 'r', title: 'Training Agreement', status: 'awaiting_employee' }], where)?.state, 'sent');
});

test('starter documents: titles, placeholders and loading only what is missing', () => {
  assert.equal(isTrainingAgreement(' Training agreement – Level 3'), true);
  assert.equal(isTrainingAgreement('Employment contract – hourly'), false);
  assert.equal(starterDocuments.length, 6);
  const handbook = starterDocuments.find((d) => d.title === 'Employee Handbook')!;
  assert.equal(handbook.kind, 'policy');
  assert.ok(handbook.body.length > 100_000 && handbook.body.length < 400_000);
  assert.deepEqual(placeholders(handbook.body), []);   // nothing for HR to fill in
  const agreement = starterDocuments.find((d) => d.title === 'Training Agreement')!;
  assert.equal(agreement.kind, 'contract');
  assert.equal(agreement.requiresCountersign, true);
  assert.deepEqual(placeholders(agreement.body), ['name', 'course', 'provider', 'trainingStart', 'trainingEnd', 'maxCost', 'costBreakdown', 'trainingTime']);
  assert.deepEqual(
    missingStarterDocuments(['employment contract - hourly', 'Employment contract – salaried']).map((d) => d.title),
    ['Training Agreement', 'Restrictive Covenant', 'Restrictive Covenant Guidance', 'Employee Handbook'],
  );
  assert.deepEqual(missingStarterDocuments(starterDocuments.map((d) => d.title)), []);
});

test('every placeholder in the starter documents is filled automatically or has a form label', () => {
  for (const d of starterDocuments) {
    for (const key of placeholders(d.body)) assert.ok(AUTO_FIELDS.has(key) || fieldLabels[key], `${d.title}: ${key}`);
  }
});

test('the restrictive covenant is a countersigned policy that can be sent in bulk (nothing for HR to fill in)', () => {
  const d = starterDocuments.find((x) => x.title === 'Restrictive Covenant')!;
  assert.equal(d.kind, 'policy');
  assert.equal(d.requiresCountersign, true);
  assert.deepEqual(placeholders(d.body), ['name', 'today']);
});
