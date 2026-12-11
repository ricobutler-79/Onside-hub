import { test } from 'node:test';
import assert from 'node:assert/strict';
import { referenceFileName, referencePdf, type ReferenceFile } from './reference-pdf.ts';

const file: ReferenceFile = {
  club: 'Example Club', candidate: 'Sam Example', role: 'Playworker',
  referee: { name: 'Pat Referee', email: 'pat@example.test', organisation: 'Example School', relationship: 'Teacher' },
  sentAt: '2026-12-10T09:00:00Z', receivedAt: '2026-12-10T15:00:00Z',
  outcome: 'Verified automatically when the referee sent it', reviewedAt: '2026-12-10T15:00:00Z', reviewNotes: null,
  response: {
    referee_position: 'Head of PE', relationship: 'Taught them for 18 months', dates_employed: 'Sept 2025 to now', role_and_duties: 'Student',
    skill_reliability: 'Excellent', skill_with_children: 'Can’t say', skill_teamwork: 'Good', skill_communication: 'Good', skill_initiative: 'Excellent',
    strengths: 'Calm and organised. '.repeat(40), suitability: 'Very suitable', safeguarding_concerns: 'no', disciplinary: 'no', would_reemploy: 'yes',
    confirmation: 'Pat Referee',
  },
};

test('a reference becomes a PDF with a tidy file name', () => {
  const pdf = referencePdf(file);
  assert.equal(pdf.subarray(0, 8).toString('latin1'), '%PDF-1.7');
  assert.equal(referenceFileName(file), 'Reference - Sam Example - from Pat Referee.pdf');
  assert.equal(referenceFileName({ ...file, candidate: '../"x"', referee: { ...file.referee, name: '' } }), 'Reference - ..x - from referee.pdf');
});

test('a flagged reference still draws', () => {
  const pdf = referencePdf({ ...file, outcome: 'Waiting for HR review', reviewedAt: null,
    response: { ...file.response, safeguarding_concerns: 'yes', safeguarding_details: 'A complaint in 2025, not upheld.', would_reemploy: 'no' } });
  assert.ok(pdf.length > 1000);
});
