import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profitYear, readWeeklySales, weekStart, weeksInYear, yearStart } from './profit-weeks.ts';

test('week 1 starts on the Monday on or before 1 September (matches the database)', () => {
  assert.equal(yearStart(2026), '2026-08-31');
  assert.equal(yearStart(2025), '2025-09-01');
  assert.equal(yearStart(2030), '2030-08-26');
  assert.equal(weekStart(2026, 1), '2026-08-31');
  assert.equal(weekStart(2026, 5), '2026-09-28');
  assert.equal(weeksInYear(2026), 53);
  assert.equal(weekStart(2026, 53), '2027-08-30');
  assert.equal(profitYear('2026-12-06'), 2026);
  assert.equal(profitYear('2027-03-01'), 2026);
});

test('reads week number then amount, with a heading and spreadsheet tabs', () => {
  assert.deepEqual(readWeeklySales('Week\tSales\n1\t£1,234.56\nWeek 2\t980\nwk 5 1,000.5', 2026), [
    { week_start: '2026-08-31', amount_pence: 123456 },
    { week_start: '2026-09-07', amount_pence: 98000 },
    { week_start: '2026-09-28', amount_pence: 100050 },
  ]);
});

test('reads a date for the week and moves it to the Monday', () => {
  assert.deepEqual(readWeeklySales('w/b 31/08/2026\t500\n30/9/26 250.25\n1\t2026-10-05\t10', 2026), [
    { week_start: '2026-08-31', amount_pence: 50000 },
    { week_start: '2026-09-28', amount_pence: 25025 },
    { week_start: '2026-10-05', amount_pence: 1000 },
  ]);
});

test('reads a plain column of amounts from a starting week; a blank line skips a week', () => {
  assert.deepEqual(readWeeklySales('100\n\n300\n', 2026, 4), [
    { week_start: '2026-09-21', amount_pence: 10000 },
    { week_start: '2026-10-05', amount_pence: 30000 },
  ]);
});

test('says which line is wrong and never guesses', () => {
  assert.match(readWeeklySales('1 100\n2 lots', 2026) as string, /^Line 2/);
  assert.match(readWeeklySales('54 100', 2026) as string, /1 to 53/);
  assert.match(readWeeklySales('1 100\n31/08/2026 200', 2026) as string, /twice/);
  assert.match(readWeeklySales('  \n', 2026) as string, /at least one/);
});
