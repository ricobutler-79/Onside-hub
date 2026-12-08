import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandLabel, shiftStream, sessionBand, sessionDetail, durationText, lastEndedPeriod, minutesBetween, payPeriod, payrollCsv, periodRange } from './rota.ts';

test('pay periods run from the 26th to the 25th', () => {
  assert.equal(payPeriod('2026-11-25'), '2026-11');
  assert.equal(payPeriod('2026-11-26'), '2026-12');
  assert.equal(payPeriod('2026-12-26'), '2027-01');
  assert.deepEqual(periodRange('2027-01'), { start: '2026-12-26', end: '2027-01-25' });
  assert.equal(lastEndedPeriod('2026-12-06'), '2026-11');
});

test('times', () => {
  assert.equal(minutesBetween('07:30:00', '08:45:00'), 75);
  assert.equal(durationText(165), '2h 45m');
  assert.equal(durationText(60), '1h');
  assert.equal(durationText(30), '30m');
  assert.equal(durationText(0), '0m');
});

test('payroll CSV is sorted, protected against formulas and in pounds', () => {
  const csv = payrollCsv('2026-11', [
    { person_name: 'Sam Smith', shift_date: '2026-11-12', site_name: 'Brookhurst', label: 'Kids Club', basis: 'hourly',
      hourly_pence: 1250, worked_minutes: 180, break_minutes: 15, amount_pence: 3438, reason: null },
    { person_name: '=Alex', shift_date: '2026-11-10', site_name: 'Brookhurst', label: 'Kids Club', basis: 'hourly',
      hourly_pence: 1250, worked_minutes: 120, break_minutes: 0, amount_pence: 2500, reason: 'Stayed late' },
  ]);
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 3);
  assert.match(rows[1]!, /^"2026-11","'=Alex"/);
  assert.match(rows[2]!, /"2.75","34.38",""$/);
});

test('payroll CSV adds a holiday pay row per person after the shifts', () => {
  const csv = payrollCsv('2026-12', [], [
    { person_name: 'Sam Smith', method: 'termly', rate_bp: 1207, from_period: '2026-09', to_period: '2026-12',
      earnings_pence: 37500, holiday_pence: 4526 },
  ]);
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 2);
  assert.match(rows[1]!, /"Holiday pay 12.07%","Holiday pay",.*"45.26","Built up from shifts in pay periods 2026-09 to 2026-12/);
});

test('shifts are grouped into parts of the day', () => {
  assert.equal(sessionBand('Breakfast club', '07:00:00'), 'breakfast');
  assert.equal(sessionBand('WAM club', '08:00:00'), 'breakfast');
  assert.equal(sessionBand('Lunch', '12:00:00'), 'lunch');
  assert.equal(sessionBand('Curriculum PE', '08:45:00'), 'school_am');
  assert.equal(sessionBand('Curriculum PE', '13:00:00'), 'school_pm');
  assert.equal(sessionBand('After-school club · Football', '15:15:00'), 'after');
  assert.equal(sessionBand('Late session', '16:30:00'), 'late');
  assert.equal(sessionDetail('After-school club · Football', 'after'), 'Football');
  assert.equal(sessionDetail('Breakfast club', 'breakfast'), '');
  assert.equal(sessionDetail('Curriculum PE', 'school_pm'), 'Curriculum PE');
});

test('school-day sessions at a wraparound site count as schools', () => {
  assert.equal(shiftStream(true, 'breakfast'), 'wraparound');
  assert.equal(shiftStream(true, 'lunch'), 'schools');
  assert.equal(shiftStream(true, 'school_pm'), 'schools');
  assert.equal(shiftStream(true, 'late'), 'wraparound');
  assert.equal(shiftStream(false, 'after'), 'schools');
  assert.equal(shiftStream(false, 'breakfast'), 'schools');
});

test('wraparound afternoon sessions are the Kids Club and Late Kids Club', () => {
  assert.equal(bandLabel('after', ['wraparound']), 'Kids Club');
  assert.equal(bandLabel('late', ['wraparound']), 'Late Kids Club');
  assert.equal(bandLabel('after', ['schools']), 'After-school clubs');
  assert.equal(bandLabel('after', ['wraparound', 'schools']), 'Kids Club / After-school clubs');
  assert.equal(bandLabel('breakfast', ['wraparound']), 'Breakfast');
});
