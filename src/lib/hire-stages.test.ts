import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hireStages } from './hire-stages.ts';

const done = (key: string) => ({ key, status: 'done' });

test('a new applicant starts at Application', () => {
  const { stages, current } = hireStages({
    tasks: [{ key: 'application_received', status: 'todo' }],
    checks: [],
    blockers: ['Check: Identity', 'Training: KCSIE completed in the last 12 months', 'Training: Allergies and anaphylaxis in date'],
    contractSigned: false,
  });
  assert.equal(current, 'application');
  assert.deepEqual(stages.map((s) => s.key), ['application', 'interview', 'vetting', 'training', 'contract']);
  assert.equal(stages[3]!.done, 0);
});

test('identity and right to work tick off separately from DBS', () => {
  const { stages, current } = hireStages({
    tasks: [done('application_received'), done('references_requested'), done('interview_one')],
    checks: [
      { type: 'identity', status: 'verified' },
      { type: 'right_to_work', status: 'verified' },
      { type: 'dbs', status: 'requested' },
    ],
    blockers: ['Check: DBS'],
    contractSigned: false,
  });
  assert.equal(current, 'vetting');
  assert.equal(stages[2]!.done, 2);
  assert.equal(stages[2]!.total, 3);
  assert.equal(stages[3]!.complete, true);
});

test('everything done leaves no current stage', () => {
  const { current } = hireStages({
    tasks: [done('application_received'), { key: 'references_requested', status: 'not_applicable' }, done('interview_one')],
    checks: ['identity', 'right_to_work', 'dbs'].map((type) => ({ type, status: 'verified' })),
    blockers: [],
    contractSigned: true,
  });
  assert.equal(current, null);
});

test('references count as done once enough are verified, with no step to tick', () => {
  const stage = (verified: number) => hireStages({
    tasks: [done('application_received')], checks: [], blockers: [], contractSigned: false, references: { verified, required: 2 },
  }).stages[0]!;
  assert.equal(stage(0).complete, false);
  assert.equal(stage(1).done, 1);
  assert.equal(stage(2).complete, true);
});
