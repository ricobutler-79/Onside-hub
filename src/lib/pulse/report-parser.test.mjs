// Run with: npm run test:unit
// Pulse parser cases carried over unchanged from Onside Hub v1 (tests/report-import.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPulseSessionRules, parseReport, reportTSV, summarise } from './report-parser.ts';
import { reportRowsSchema, reportSchema, formatReportValidationError } from './report-validation.ts';

const row = (name = 'Kids Club', gross = '£315') => `${name}\t10/30\t10/30\t10/30\t10/30\t10/30\t${gross}`;
const payload = (rows) => ({ id: 'import-regression', setting: 'BT Kids Club', week: '2026-11-02', dateConfirmed: true, rows, notes: '', updatedAt: '', revision: 'new' });

// The real BT clipboard paste supplied for the week commencing 2 November 2026.
// Its four descriptive columns must not be combined into the club-name field.
const BT_PASTE = `Club\tSchool\tSession\tTime\tMon\tTue\tWed\tThu\tFri\tWeekly
Activities in the Lodge\tActivities in the Lodge - 15:15\tAfter School 1\t15:15:00\t
38
26
29
26
23
£894.60
Archery KS1\tArchery KS1 - 15:15\tAfter School 1 Specialist\t15:15:00\t
0
0
6
0
0
£37.80
Bootcamp KS2\tBootcamp KS2 - 15:15\tAfter School 1 Specialist\t15:15:00\t
0
0
0
13
0
£81.90
Breakfast Club\tBreakfast Club - 07:45\tBreakfast\t07:45:00\t
23
37
27
37
20
£907.20
Climb & Roll\tClimb & Roll - 15:15\tAfter School 1 Specialist\t15:15:00\t
0
19
0
0
0
£119.70
Football KS1\tFootball KS1 - 15:15\tAfter School 1 Specialist\t15:15:00\t
0
0
0
15
0
£94.50
Football KS2\tFootball KS2 - 15:15\tAfter School 1 Specialist\t15:15:00\t
0
0
16
0
0
£100.80
Hockey KS2\tHockey KS2 - 15:15\tAfter School 1 Specialist\t15:15:00\t
0
11
0
0
0
£69.30
Late Club\tLate Club - 16:30\tAfter School 2\t16:30:00\t
14
14
12
21
10
£447.30
Totals\t75\t107\t90\t112\t53\t£2,753.10
Currently weekly unit sales (live)\t437\tmonths ago`;
const BT_SOURCE_ROWS = [
  ['Activities in the Lodge', 'After School 1', '15:15:00', [38,26,29,26,23], 894.6],
  ['Archery KS1', 'After School 1 Specialist', '15:15:00', [0,0,6,0,0], 37.8],
  ['Bootcamp KS2', 'After School 1 Specialist', '15:15:00', [0,0,0,13,0], 81.9],
  ['Breakfast Club', 'Breakfast', '07:45:00', [23,37,27,37,20], 907.2],
  ['Climb & Roll', 'After School 1 Specialist', '15:15:00', [0,19,0,0,0], 119.7],
  ['Football KS1', 'After School 1 Specialist', '15:15:00', [0,0,0,15,0], 94.5],
  ['Football KS2', 'After School 1 Specialist', '15:15:00', [0,0,16,0,0], 100.8],
  ['Hockey KS2', 'After School 1 Specialist', '15:15:00', [0,11,0,0,0], 69.3],
  ['Late Club', 'After School 2', '16:30:00', [14,14,12,21,10], 447.3],
];

test('duplicate labels preserve both source rows and agree with preview and save totals', () => {
  const input = `${row()}\nKids Club\t5/15\t5/15\t5/15\t5/15\t5/15\t£157.50\nTotals\t15\t15\t15\t15\t15\t£472.50\nWeekly sales\t75`;
  const preview = parseReport(input);
  assert.deepEqual(preview.warnings, []);
  assert.equal(preview.rows.length, 2);
  assert.deepEqual(preview.rows.map(activity => activity.name), ['Kids Club', 'Kids Club']);
  assert.deepEqual(preview.rows.map(activity => activity.days[0]), [{ booked: 10, capacity: 30 }, { booked: 5, capacity: 15 }]);
  assert.equal(summarise(preview.rows).bookings, 75);
  assert.equal(summarise(preview.rows).gross, 472.5);
  assert.deepEqual(reportSchema.parse(payload(preview.rows)).rows, preview.rows);
});

test('malformed gross fails before preview with the source row identified', () => {
  assert.throws(() => parseReport(row('Kids Club', '£315.0.0')), /Row 1 .*Kids Club.*gross sales: Enter a valid gross sales amount/);
  assert.throws(() => parseReport('Late Kids Club 10/30 10/30 10/30 10/30 10/30 £315.0.0'), /Row 1 .*Late Kids Club.*gross sales: Enter a valid gross sales amount/);
});

test('activity names over the save limit fail during preview', () => {
  assert.throws(() => parseReport(row('A'.repeat(101))), /Row 1 .*activity name: Use 100 characters or fewer/);
});

test('Brookhurst imports put Wednesday Chess in breakfast and exclude Forest School from all Pulse totals', () => {
  const source = 'Chess\t0\t0\t4/30\t0\t0\t£24\nForest School\t0\t0\t4/20\t0\t0\t£24\nBreakfast Club\t0\t0\t33/60\t0\t0\t£198\nKids Club\t0\t0\t55/60\t0\t0\t£330\nTotals\t0\t0\t96\t0\t0\t£576\nWeekly sales\t96';
  const preview = parseReport(source,'Brookhurst');
  assert.deepEqual(preview.warnings,[]);
  assert.equal(preview.adjustments.length,2);
  assert.deepEqual(preview.rows.map(row=>row.name),['Chess','Breakfast Club','Kids Club']);
  const chess = preview.rows[0];
  assert.equal(chess.group,'Breakfast');
  assert.deepEqual(chess.days.map(cell=>cell.booked),[0,0,4,0,0]);
  assert.equal(chess.gross,24);
  assert.deepEqual(summarise(preview.rows).daily,[0,0,92,0,0]);
  assert.equal(summarise(preview.rows).gross,552);
  assert.equal(summarise(preview.rows.filter(row=>row.group==='Breakfast')).bookings,37);
  assert.equal(summarise(preview.rows.filter(row=>row.group==='After school')).bookings,55);
  assert.doesNotMatch(reportTSV(preview.rows),/Forest School/);
  assert.deepEqual(parseReport(reportTSV(preview.rows),'Brookhurst').rows,preview.rows);
  assert.equal(parseReport(source.replace('£576','£575'),'Brookhurst').warnings.length,1);
  const otherSetting = parseReport(source,'Oakley');
  assert.equal(otherSetting.rows.length,4);
  assert.equal(otherSetting.rows[0].group,'After school');
  assert.equal(summarise(otherSetting.rows).gross,576);
  assert.equal(applyPulseSessionRules('Brookhurst',preview.rows)[0],chess);
  assert.throws(()=>parseReport('Forest Schools\t0\t0\t4\t0\t0\t£24','Brookhurst'),/No Pulse activities remain/);
});

test('zero/zero cells retain inactive activities with unspecified capacity', () => {
  const preview = parseReport(`Coding Club\t0/0\t0/0\t0/0\t0/0\t0/0\t£0\n${row()}`);
  assert.equal(preview.rows.length, 2);
  assert.equal(preview.rows[0].name, 'Coding Club');
  assert.deepEqual(preview.rows[0].days, Array.from({ length: 5 }, () => ({ booked: 0, capacity: null })));
  assert.deepEqual(preview.warnings, []);
  assert.equal(summarise(preview.rows).bookings, 50);
  assert.equal(reportSchema.safeParse(payload(preview.rows)).success, true);
});

test('nonzero bookings against zero capacity identify the invalid row instead of dropping it', () => {
  const invalid = `Late Kids Club\t1/0\t0/0\t0/0\t0/0\t0/0\t£6.30`;
  assert.throws(() => parseReport(`${row()}\n${invalid}`), /Row 2 .*Late Kids Club.*Monday capacity: Capacity must be at least 1/);
  assert.throws(() => parseReport('Late Kids Club 1/0 0/0 0/0 0/0 0/0 £6.30'), /Row 1 .*Late Kids Club.*Monday capacity: Capacity must be at least 1/);
});

test('shared validation keeps date, cell, row-count and finite-gross save constraints', () => {
  const rows = parseReport(row()).rows;
  assert.equal(reportSchema.safeParse({ ...payload(rows), week: '2026-11-03' }).success, false);
  assert.equal(reportSchema.safeParse({ ...payload(rows), week: '2026-02-30' }).success, false);
  assert.equal(reportRowsSchema.safeParse([{ ...rows[0], gross: Infinity }]).success, false);
  assert.equal(reportRowsSchema.safeParse([{ ...rows[0], days: rows[0].days.slice(1) }]).success, false);
  assert.equal(reportRowsSchema.safeParse(Array.from({ length: 101 }, () => rows[0])).success, false);
  const invalidRows = structuredClone(rows);
  invalidRows[0].days[1].booked = 100001;
  invalidRows[0].days[2].capacity = 0;
  const invalid = reportSchema.safeParse(payload(invalidRows));
  assert.equal(invalid.success, false);
  const message = formatReportValidationError(invalid.error, invalidRows);
  assert.match(message, /Row 1 .*Kids Club.*Tuesday bookings: Bookings cannot exceed 100,000/);
  assert.match(message, /Row 1 .*Kids Club.*Wednesday capacity: Capacity must be at least 1/);
});

test('supplied totals mismatches remain visible after shared validation', () => {
  const preview = parseReport(`${row()}\nTotals\t9\t10\t10\t10\t10\t£300\nWeekly sales\t49`);
  assert.equal(preview.warnings.length, 3);
  assert.equal(summarise(preview.rows).bookings, 50);
  assert.equal(summarise(preview.rows).gross, 315);
});

test('multiline clipboard names retain the club and year group instead of just the repeated suffix', () => {
  const input = ['Activity', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Total',
    'Football Club', 'Years 3–6', '10/30', '10/30', '10/30', '10/30', '10/30', '£315',
    'Dance', 'Years 3–6', '5/15', '5/15', '5/15', '5/15', '5/15', '£157.50',
    'Totals', '15', '15', '15', '15', '15', '£472.50', 'Weekly sales', '75'].join('\n');
  const preview = parseReport(input);
  assert.deepEqual(preview.rows.map(activity => activity.name), ['Football Club Years 3–6', 'Dance Years 3–6']);
  assert.deepEqual(preview.warnings, []);
  assert.equal(summarise(preview.rows).bookings, 75);
  assert.equal(summarise(preview.rows).gross, 472.5);
});

test('TSV, Markdown and space-separated tables preserve labels, columns and totals', () => {
  const cases = [
    'Activity\tMonday\tTuesday\tWednesday\tThursday\tFriday\tTotal\nFootball Club\nYears 3–6\t1/30\t2/30\t3/30\t4/30\t5/30\t£94.50\nTotals\t1\t2\t3\t4\t5\t£94.50\nWeekly sales\t15',
    '| Activity | Mon | Tue | Wed | Thu | Fri | Total |\n| --- | --- | --- | --- | --- | --- | --- |\n| Football Club Years 3–6 | [1/30](https://btkidsclub.onsidelive.co.uk/report) | 2/30 | 3/30 | 4/30 | 5/30 | £94.50 |\n| Totals | 1 | 2 | 3 | 4 | 5 | £94.50 |\nWeekly sales\n15',
    'Activity Monday Tuesday Wednesday Thursday Friday Total\nFootball Club Years 3–6 1/30 2/30 3/30 4/30 5/30 £94.50\nTotals 1 2 3 4 5 £94.50\nWeekly sales 15',
  ];
  for (const input of cases) {
    const preview = parseReport(input);
    assert.equal(preview.rows[0].name, 'Football Club Years 3–6');
    assert.deepEqual(preview.rows[0].days.map(cell => cell.booked), [1, 2, 3, 4, 5]);
    assert.deepEqual(preview.warnings, []);
    assert.equal(summarise(preview.rows).gross, 94.5);
  }
});

test('availability badges preserve booked and capacity figures, including zero-booking days', () => {
  const raw = [
    'Activity Mon Tue Wed Thu Fri Total (gross)',
    'Breakfast Club 39/60 , Filling up',
    '39/60 , Filling up',
    '36/60 , Filling up',
    '53/60 , Filling up',
    '26/60 , Places available',
    '£1158',
    'After school\t0/30 , Waiting list only\t\u00a01 / 30 , Places available\t0/30\t0/30\t0/30\t£6',
    'Totals 39 40 36 53 26 £1164',
  ].join('\n');
  const {rows,warnings}=parseReport(raw);
  assert.deepEqual(warnings,[]);
  assert.equal(rows[0].name,'Breakfast Club');
  assert.deepEqual(rows[0].days,[39,39,36,53,26].map(booked=>({booked,capacity:60})));
  assert.deepEqual(rows[1].days,[0,1,0,0,0].map(booked=>({booked,capacity:30})));
});

test('seven-day columns and headerless extra figures are rejected instead of becoming club names', () => {
  const headers = 'Activity\tMonday\tTuesday\tWednesday\tThursday\tFriday\tSaturday\tSunday\tTotal';
  assert.throws(() => parseReport(`${headers}\nKids Club\t1\t2\t3\t4\t5\t0\t0\t£94.50`), /Monday–Friday activity columns/);
  assert.throws(() => parseReport('Kids Club\t1\t2\t3\t4\t5\t0\t0\t£94.50'), /exactly five daily figures/);
  assert.throws(() => parseReport('Kids Club 1 2 3 4 5 0 0 £94.50'), /exactly five daily figures/);
  assert.throws(() => parseReport('1\t2\t3\t4\t5\t6\t£94.50'), /club name is missing/);
});

test('missing or incomplete source rows fail rather than disappearing from a valid partial preview', () => {
  assert.throws(() => parseReport(`${row()}\nDance\t1\t2\t3\t4\t£63`), /Dance.*exactly five daily figures/);
  assert.throws(() => parseReport(`${row()}\nDance\t1\t2\t3\t4\t5`), /last activity row is incomplete/);
  assert.throws(() => parseReport('Kids Club\t1\t\t2\t3\t4\t5\t£94.50'), /table cell is blank/);
});

test('the real BT paste maps only Club to the name and reconciles all nine rows', () => {
  const preview = parseReport(BT_PASTE);
  assert.deepEqual(preview.rows.map(activity => activity.name), BT_SOURCE_ROWS.map(source => source[0]));
  assert.deepEqual(preview.rows.map(activity => activity.group), ['After school', 'After school', 'After school', 'Breakfast', 'After school', 'After school', 'After school', 'After school', 'Late club']);
  assert.deepEqual(preview.rows.map(activity => activity.days.map(cell => cell.booked)), BT_SOURCE_ROWS.map(source => source[3]));
  assert.deepEqual(preview.rows.map(activity => activity.gross), BT_SOURCE_ROWS.map(source => source[4]));
  assert.equal(preview.rows.every(activity => activity.days.every(cell => cell.capacity === null)), true);
  assert.deepEqual(preview.warnings, []);
  const summary = summarise(preview.rows);
  assert.deepEqual(summary.daily, [75,107,90,112,53]);
  assert.equal(summary.bookings, 437);
  assert.equal(summary.gross, 2753.1);
  assert.deepEqual(reportSchema.parse(payload(preview.rows)).rows, preview.rows);
  assert.deepEqual(parseReport(reportTSV(preview.rows)).rows, preview.rows);
});

test('BT complete TSV and one-cell-per-line copies retain the same exact club names', () => {
  const header = 'Club\tSchool\tSession\tTime\tMon\tTue\tWed\tThu\tFri\tWeekly';
  const sourceRows = BT_SOURCE_ROWS.map(([name,session,time,days,gross]) => [name,`${name} - ${time.slice(0,5)}`,session,time,...days,`£${gross.toFixed(2)}`].join('\t'));
  const tsv = [header,...sourceRows,'Totals\t75\t107\t90\t112\t53\t£2,753.10','Currently weekly unit sales (live)\t437\t2 months ago'].join('\n');
  const expected = parseReport(BT_PASTE);
  assert.deepEqual(parseReport(tsv), expected);
  assert.deepEqual(parseReport(tsv.replaceAll('\t','\n')), expected);
  assert.deepEqual(parseReport(tsv.replace(header,header.replaceAll('\t',' '))), expected);
  assert.deepEqual(parseReport(tsv.replace('Currently weekly unit sales (live)\t437\t2 months ago','Currently weekly unit sales (live) 437 2 months ago')), expected);
});

test('BT header positions select Club and Session even when descriptive columns are reordered', () => {
  const preview = parseReport('School\tTime\tClub\tSession\tMon\tTue\tWed\tThu\tFri\tWeekly\nSchool label - 07:45\t07:45:00\tMorning Lodge\tBreakfast\t1\t2\t3\t4\t5\t£94.50\nSchool label - 16:30\t16:30:00\tAfternoon Lodge\tAfter School 2\t1\t2\t3\t4\t5\t£94.50');
  assert.deepEqual(preview.rows.map(activity => [activity.name,activity.group]), [['Morning Lodge','Breakfast'],['Afternoon Lodge','Late club']]);
  assert.deepEqual(preview.warnings, []);
});

test('BT ambiguous or missing metadata and weekday cells cannot shift the club name', () => {
  assert.throws(() => parseReport(BT_PASTE.replace('Activities in the Lodge\tActivities in the Lodge - 15:15','15:15:00\tActivities in the Lodge - 15:15')), /club name is missing/);
  assert.throws(() => parseReport(BT_PASTE.replace('Club\tSchool\tSession\tTime\tMon','Club\tSession\tTime\tMon')), /each Club, School, Session and Time column/);
  assert.throws(() => parseReport(BT_PASTE.replace('Activities in the Lodge\tActivities in the Lodge - 15:15\tAfter School 1\t15:15:00','Activities in the Lodge\tAfter School 1\t15:15:00')), /exactly five daily figures/);
  assert.throws(() => parseReport(BT_PASTE.replace('Activities in the Lodge\tActivities in the Lodge - 15:15\tAfter School 1\t15:15:00','Activities in the Lodge Activities in the Lodge - 15:15 After School 1 15:15:00')), /exactly five daily figures/);
  assert.throws(() => parseReport(BT_PASTE.replace('Activities in the Lodge - 15:15\tAfter School 1','\tAfter School 1')), /table cell is blank/);
  assert.throws(() => parseReport(BT_PASTE.replace('After School 1\t15:15:00','Unspecified\t15:15:00')), /Session column must identify/);
  assert.throws(() => parseReport(BT_PASTE.replace('After School 1\t15:15:00','After School 1\tSchool label')), /separate Club, School, Session and Time cells/);
  assert.throws(() => parseReport(BT_PASTE.replace('\n38\n26\n29\n26\n23\n','\n38\n26\n29\n26\n')), /exactly five daily figures/);
  assert.throws(() => parseReport(BT_PASTE.replace('Mon\tTue\tWed\tThu\tFri\tWeekly','Tue\tMon\tWed\tThu\tFri\tWeekly')), /Monday–Friday activity columns/);
  assert.throws(() => parseReport(BT_PASTE.replace('Mon\tTue\tWed\tThu\tFri\tWeekly','Mon\tTue\tWed\tThu\tFri\tSat\tSun\tWeekly')), /Monday–Friday activity columns/);
});

test('BT totals and live weekly summary remain checked and only the final relative timestamp is omitted', () => {
  const wrongTotals = BT_PASTE.replace('Totals\t75\t107\t90\t112\t53\t£2,753.10','Totals\t74\t107\t90\t112\t53\t£2,753.00').replace('(live)\t437','(live)\t436');
  assert.equal(parseReport(wrongTotals).warnings.length, 3);
  assert.throws(() => parseReport(BT_PASTE.replace('months ago','Extra club information')), /last activity row is incomplete/);
  assert.throws(() => parseReport(`${BT_PASTE}\nAnother club`), /last activity row is incomplete/);
  assert.throws(() => parseReport(BT_PASTE.replace('\tmonths ago','\nCurrently weekly unit sales (live)\t437')), /More than one weekly sales total/);
});

// Entirely synthetic figures and income: these fixtures do not supply any
// missing production-report amount or create a saved Byfield report.
const BYFIELD_FORMAT = 'Club\tSchool\tSession\tTime\tMon\tTue\tWed\tThu\tFri\tWeekly\nOnside Kids Club\tByfield\tSession1\t15:15:00\t1\t2\t3\t4\t5\t£90\nLate Kids Club\tByfield\tSession2\t16:30:00\t2\t0\t1\t1\t0\t£12.34';

test('Byfield Session1 and Session2 aliases retain club names, daily figures and supplied income', () => {
  const preview = parseReport(BYFIELD_FORMAT);
  assert.deepEqual(preview.rows.map(activity => [activity.name, activity.group]), [['Onside Kids Club', 'After school'], ['Late Kids Club', 'Late club']]);
  assert.deepEqual(preview.rows.map(activity => activity.days.map(cell => cell.booked)), [[1,2,3,4,5], [2,0,1,1,0]]);
  assert.deepEqual(preview.rows.map(activity => activity.gross), [90, 12.34]);
  assert.equal(preview.rows.every(activity => activity.days.every(cell => cell.capacity === null)), true);
  assert.deepEqual(preview.warnings, []);
  assert.deepEqual(summarise(preview.rows).daily, [3,2,4,5,5]);
  assert.equal(summarise(preview.rows).bookings, 19);
  assert.equal(summarise(preview.rows).gross, 102.34);
  assert.deepEqual(reportSchema.parse({ ...payload(preview.rows), setting: 'Byfield' }).rows, preview.rows);
  assert.deepEqual(parseReport(BYFIELD_FORMAT.replace('Session1', 'Session 1').replace('Session2', 'Session 2')), preview);
});

test('Byfield aliases do not accept missing final income or unsupported session identifiers', () => {
  assert.throws(() => parseReport(BYFIELD_FORMAT.replace('\t£12.34', '')), /last activity row is incomplete/);
  assert.throws(() => parseReport(BYFIELD_FORMAT.replace('Session1', 'Session10')), /Session column must identify/);
  assert.throws(() => parseReport(BYFIELD_FORMAT.replace('Session2', 'Session2 Extra')), /Session column must identify/);
});

test('Oakley four-day paste reconciles every activity, round-trips and excludes closed Friday', () => {
  const raw = [
    ['Activity','Monday','Tuesday','Wednesday','Thursday','Total (gross)'],
    ['Breakfast Club','9/36','24/36','20/36','14/36','£452.25'],
    ['Kids Club','12/36','14/36','18/36','10/36','£364.5'],
    ['Football Club',0,0,0,'18/20','£121.5'],
    ['Multi- Sports',0,'16/16',0,0,'£108'],
    ['Climb and Roll',0,0,'16/16',0,'£108'],
    ['Lego Club','8/16',0,0,0,'£54'],
    ['Craft Club',0,0,0,'5/16','£33.75'],
    ['Late Kids Club','7/30','12/30','13/30','11/30','£290.25'],
    ['Totals',36,66,67,58,'£1532.25'],['Weekly sales',227],
  ].flat().join('\n');
  const result = parseReport(raw.replace('9/36', '[9/36](https://oakley.onsidelive.co.uk/report?camp=1&dayName=Monday)'), 'Oakley');
  const totals = summarise(result.rows);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.rows.length, 8);
  assert.deepEqual(totals.daily,[36,66,67,58,0]);
  assert.deepEqual(totals.closed,[false,false,false,false,true]);
  assert.equal(totals.bookings, 227);
  assert.equal(totals.gross, 1532.25);
  assert.deepEqual(reportSchema.parse(payload(result.rows)).rows, result.rows);
  assert.deepEqual(parseReport(reportTSV(result.rows)).rows, result.rows);
  assert.equal(result.rows[2].days[0].closed, undefined);
  assert.equal(result.rows[2].days[4].capacity, null);
  assert.throws(()=>parseReport(raw.replace('9/36\n','')), /exactly 4 daily figures/);
  assert.equal(parseReport(raw.replace('Weekly sales\n227','Weekly sales\n228')).warnings.length,1);
});
test('calendar headers align a midweek closure and a one-day week without shifting bookings',()=>{
  const mid = parseReport('Activity Mon Wed Thu Fri Total\nClub A 1 3 4 5 £13');
  assert.deepEqual(summarise(mid.rows).daily,[1,0,3,4,5]);
  assert.equal(mid.rows[0].days[1].closed,true);
  assert.deepEqual(summarise(parseReport('Activity Wed Total\nClub A 2 £12').rows).daily,[0,0,2,0,0]);
  assert.throws(()=>parseReport('Activity Mon Wed Wed Fri Total\nClub A 1 2 3 4 £10'),/calendar order/);
  assert.throws(()=>parseReport('Club A 1 2 3 4 £10'),/exactly five daily figures/);
});

test('session total lines are not counted as activities', () => {
  const raw = ['Activity\tMonday\tTuesday\tWednesday\tThursday\tFriday\tTotal',
    row('Breakfast Club', '£300'), 'Session total\t10\t10\t10\t10\t10\t£300',
    row('Kids Club', '£315'), row('Dance', '£100'), 'Session total\t20\t20\t20\t20\t20\t£415'].join('\n');
  const { rows } = parseReport(raw);
  assert.deepEqual(rows.map((r) => r.name), ['Breakfast Club', 'Kids Club', 'Dance']);
  assert.equal(summarise(rows).bookings, 150);
  assert.equal(summarise(rows).gross, 715);
});
