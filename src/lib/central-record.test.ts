// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordChecks, recordGaps } from './central-record.ts';
import type { CentralRecordRow } from './types.ts';

const today = '2026-12-06';
const fmt = (d: string) => d;
const base = {
  person_id: 'p', first_name: 'Test', last_name: 'Person', status: 'active', work_area: 'school_coaching',
  setting: 'School', start_date: '2025-09-01', job_title: 'Coach', date_of_birth: '1990-01-01', home_address: '1 Street',
  identity_status: 'verified', identity_checked_on: '2026-01-01', identity_evidence: 'Passport', identity_checked_by: 'hr@x.test',
  right_to_work_status: 'verified', right_to_work_checked_on: '2026-01-01', right_to_work_evidence: 'Passport', right_to_work_checked_by: null,
  dbs_status: 'verified', dbs_checked_on: '2026-01-01', dbs_certificate: '001234567890', dbs_evidence: null, dbs_checked_by: null,
  barred_list_status: 'verified', barred_list_checked_on: '2026-01-01', barred_list_checked_by: null,
  prohibition_status: 'not_required', prohibition_checked_on: null, prohibition_checked_by: null,
  overseas_status: 'not_required', overseas_checked_on: null, overseas_evidence: null,
  qualifications_status: 'verified', qualifications_checked_on: null, qualifications_evidence: null,
  references_status: 'verified', references_checked_on: null, disqualification_status: 'verified', disqualification_checked_on: null,
  safeguarding_training_on: null, first_aid_on: null, next_review_on: null,
} as unknown as CentralRecordRow;

test('a complete record has every check in order and no gaps', () => {
  const checks = recordChecks(base, [], [], today, fmt);
  assert.deepEqual(checks.map((c) => c.key), [
    'identity', 'right_to_work', 'dbs', 'barred_list', 'prohibition', 'overseas', 'qualifications',
    'references', 'disqualification', 'safeguarding', 'first_aid',
  ]);
  assert.equal(checks[2]?.detail, 'No. 001234567890');
  assert.deepEqual(recordGaps(base, checks), []);
});

test('missing address, evidence and DBS number are flagged', () => {
  const r = { ...base, home_address: null, identity_evidence: null, dbs_certificate: null } as CentralRecordRow;
  const gaps = recordGaps(r, recordChecks(r, [], [], today, fmt));
  assert.equal(gaps.length, 3);
  assert.ok(gaps.includes('address'));
});

test('training comes from qualifications, like the staff passport', () => {
  const held = [
    { title: 'KCSIE 2026 update', category: 'Safeguarding', completed_on: '2026-09-01', expires_on: '2027-09-01', no_expiry: false },
    { title: 'Paediatric First Aid', category: 'First aid', completed_on: '2022-01-01', expires_on: '2025-01-01', no_expiry: false },
  ];
  const checks = recordChecks(base, held, [], today, fmt);
  assert.equal(checks.find((c) => c.key === 'safeguarding')?.status, 'verified');
  assert.equal(checks.find((c) => c.key === 'safeguarding')?.detail, 'Valid until 2027-09-01');
  assert.equal(checks.find((c) => c.key === 'first_aid')?.status, 'needs_action');
});
