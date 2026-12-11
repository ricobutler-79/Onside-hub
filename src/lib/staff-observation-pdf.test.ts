import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staffObservationFileName, staffObservationPdf, type StaffObservationFile } from './staff-observation-pdf.ts';

const file: StaffObservationFile = {
  club: 'Example Club', staff: 'Sam Example', context: 'schools', observedOn: '2026-12-09', setting: 'Example Primary School',
  yearGroup: 'Year 4', activity: 'Games', observer: 'Pat Observer',
  ratings: {
    safety: { score: 4, seen: ['Space and kit checked', 'Headcounts'], note: '' },
    subject: { score: 2, seen: [], note: 'Explanations ran long. '.repeat(30) },
    prof: { score: 'ns', seen: [], note: 'Handover not seen on the day.' },
  },
  overall: 'on_track', wentWell: 'Calm voice and good control of the class.', nextSteps: 'Keep explanations under a minute.',
  selfStrengths: ['voice', 'active'], selfImprove: 'subject', selfNote: 'I think I talk for too long.',
  replyWell: 'The children stayed active.', replyHelp: null, readAt: '2026-12-10T09:00:00Z', discussedAt: null,
};

test('a shared observation becomes a PDF with a tidy file name', () => {
  const pdf = staffObservationPdf(file);
  assert.equal(pdf.subarray(0, 8).toString('latin1'), '%PDF-1.7');
  assert.equal(staffObservationFileName(file), 'Observation - Sam Example - 2026-12-09.pdf');
  assert.equal(staffObservationFileName({ ...file, staff: '../"x"', observedOn: null }), 'Observation - ..x - undated.pdf');
});

test('an observation with nothing scored and no self-assessment still draws', () => {
  const pdf = staffObservationPdf({ ...file, context: 'wraparound', ratings: {}, overall: null, wentWell: null, nextSteps: null,
    selfStrengths: [], selfImprove: null, selfNote: null, replyWell: null, readAt: null });
  assert.ok(pdf.length > 1000);
});
