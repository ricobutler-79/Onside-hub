import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averageDays, canNudge, idleDays, isStuck, journeySteps, nextMove, type JourneyRow } from './journey.ts';

const base: JourneyRow = {
  application_id: 'a', outcome: 'active', invited_at: null, opened_at: null, form_status: null,
  form_submitted_at: null, form_accepted_at: null, files_waiting: 0, files_accepted: 0, files_returned: 0,
  kinds_sent: [], first_file_at: null, to_sign: 0, signed: 0, cleared_at: null, last_activity_at: null, last_nudged_at: null,
};
const now = Date.parse('2026-12-08T12:00:00Z');
const row = (changes: Partial<JourneyRow>): JourneyRow => ({ ...base, ...changes });

test('the next move follows the journey in order', () => {
  assert.deepEqual(nextMove(base), { who: 'us', text: 'Send them the application form' });
  assert.equal(nextMove(row({ invited_at: '2026-12-01', form_status: 'draft' }))?.text, 'Open the invitation');
  assert.equal(nextMove(row({ invited_at: '2026-12-01', opened_at: '2026-12-02', form_status: 'draft' }))?.text, 'Finish the application form');
  assert.equal(nextMove(row({ invited_at: '2026-12-01', form_status: 'submitted' }))?.who, 'us');
  const accepted = { invited_at: '2026-12-01', form_status: 'accepted' as const };
  assert.equal(nextMove(row(accepted))?.text, 'Send their CV');
  assert.equal(nextMove(row({ ...accepted, files_waiting: 2, kinds_sent: ['cv', 'identity'] }))?.text, 'Check 2 files they sent');
  assert.equal(nextMove(row({ ...accepted, files_returned: 1, kinds_sent: [] }))?.text, 'Send a clearer copy of a file');
  const files = { ...accepted, kinds_sent: ['cv', 'identity', 'right_to_work'], files_accepted: 3 };
  assert.equal(nextMove(row({ ...files, to_sign: 1 }))?.text, 'Sign 1 document');
  assert.equal(nextMove(row(files))?.who, 'us');
  assert.equal(nextMove(row({ ...files, cleared_at: '2026-12-07' })), null);
});

test('steps light up as milestones are reached; qualifications are optional', () => {
  assert.deepEqual(journeySteps(base), [false, false, false, false, false, false]);
  assert.deepEqual(
    journeySteps(row({ invited_at: 'x', opened_at: 'x', form_status: 'accepted', kinds_sent: ['cv', 'identity', 'right_to_work'], signed: 1, cleared_at: 'x' })),
    [true, true, true, true, true, true],
  );
  assert.equal(journeySteps(row({ kinds_sent: ['qualification'] }))[3], false);
  assert.equal(journeySteps(row({ kinds_sent: ['cv'] }))[3], true, 'ID and right to work go through Zinc, not uploads');
  assert.equal(journeySteps(row({ signed: 1, to_sign: 1 }))[4], false);
});

test('stuck means waiting on them and quiet for five days', () => {
  const waiting = row({ invited_at: '2026-12-01', form_status: 'draft', last_activity_at: '2026-12-02T12:00:00Z' });
  assert.equal(idleDays(waiting, now), 6);
  assert.equal(isStuck(waiting, now), true);
  assert.equal(isStuck({ ...waiting, last_activity_at: '2026-12-05T12:00:00Z' }, now), false);
  assert.equal(isStuck(row({ invited_at: '2026-12-01', form_status: 'submitted', last_activity_at: '2026-11-01' }), now), false, 'waiting on us is not stuck');
  assert.equal(isStuck({ ...waiting, outcome: 'hired' }, now), false);
});

test('reminders are at least a day apart', () => {
  assert.equal(canNudge(base, now), true);
  assert.equal(canNudge(row({ last_nudged_at: '2026-12-08T01:00:00Z' }), now), false);
  assert.equal(canNudge(row({ last_nudged_at: '2026-12-07T11:00:00Z' }), now), true);
});

test('average days only counts applications that reached both milestones', () => {
  const rows = [
    row({ invited_at: '2026-12-01T00:00:00Z', form_submitted_at: '2026-12-03T00:00:00Z' }),
    row({ invited_at: '2026-12-01T00:00:00Z', form_submitted_at: '2026-12-02T00:00:00Z' }),
    row({ invited_at: '2026-12-01T00:00:00Z' }),
  ];
  assert.equal(averageDays(rows, 'invited_at', 'form_submitted_at'), 1.5);
  assert.equal(averageDays(rows, 'invited_at', 'cleared_at'), null);
});
