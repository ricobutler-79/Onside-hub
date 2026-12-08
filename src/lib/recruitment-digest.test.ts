import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigests, digestApplicant, digestSubject, type DigestRow } from './recruitment-digest.ts';
import type { JourneyRow } from './journey.ts';

const now = Date.parse('2026-12-08T07:30:00Z');
const journey = (changes: Partial<JourneyRow> = {}): JourneyRow => ({
  application_id: 'a', outcome: 'active', invited_at: '2026-12-01T09:00:00Z', opened_at: '2026-12-01T10:00:00Z', form_status: 'accepted',
  form_submitted_at: '2026-12-02T09:00:00Z', form_accepted_at: '2026-12-02T12:00:00Z', files_waiting: 0, files_accepted: 3, files_returned: 0,
  kinds_sent: ['cv', 'identity', 'right_to_work'], first_file_at: null, to_sign: 0, signed: 0, cleared_at: null,
  last_activity_at: '2026-12-07T09:00:00Z', last_nudged_at: null, ...changes,
});
const row = (changes: Partial<DigestRow> = {}): DigestRow => ({
  org_id: 'o1', org_name: 'Club A', org_slug: 'club-a', recipients: ['hr@club-a.test'], application_id: 'a', person_name: 'Sam Example',
  role_title: 'Sports coach', journey: journey(), refs_to_review: 0, refs_waiting: 0, refs_to_send: 0, checks_missing: 0, training_missing: [], ...changes,
});

test('lists our moves and what we are waiting for, without repeating itself', () => {
  const a = digestApplicant(row({ refs_to_review: 1, refs_waiting: 1, checks_missing: 2, training_missing: ['Training: KCSIE completed in the last 12 months'] }), now);
  assert.deepEqual(a.ours, ['Review 1 reference that came back', 'Verify 2 checks (ID, right to work, DBS)']);
  assert.deepEqual(a.theirs, ['1 referee still to reply', 'Training to complete: KCSIE completed in the last 12 months']);
  assert.equal(a.stuckDays, null);
});

test('keeps the general line when it is the only thing left', () => {
  assert.deepEqual(digestApplicant(row(), now).ours, ['Finish their checks and clear them to start']);
});

test('flags an applicant who has gone quiet', () => {
  const a = digestApplicant(row({ journey: journey({ form_status: 'draft', last_activity_at: '2026-12-01T10:00:00Z' }) }), now);
  assert.deepEqual(a.theirs, ['Finish the application form']);
  assert.equal(a.stuckDays, 6);
});

test('one digest per club, skipping clubs with nobody to tell', () => {
  const digests = buildDigests([
    row(), row({ application_id: 'b', person_name: 'Alex Sample', journey: journey({ application_id: 'b', form_status: 'draft' }) }),
    row({ org_id: 'o2', org_name: 'Club B', recipients: [] }),
  ], now);
  assert.equal(digests.length, 1);
  assert.equal(digests[0]!.applicants.length, 2);
  assert.equal(digestSubject(digests[0]!), 'Recruitment update: 2 open applicants, 1 waiting on us');
});
