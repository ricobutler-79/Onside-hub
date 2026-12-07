import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ledgerRows, statementDates, statementTotals } from './msf.ts';
import { statementFileName, statementPdf, statementWorkbook } from './msf-files.ts';
import { fitText, textWidth } from './pdf.ts';
import type { MsfLine, SalesLineRow } from './types.ts';
import { excelDate, sheetNames } from './xlsx.ts';

const line: MsfLine = {
  sales_month_id: 'm1', month: '2026-11-01', imported_at: '2026-12-01', setting_id: 's1', setting_name: 'Example: Primary/Club',
  msf_exempt: false, exempt_reason: null, franchise_id: 'f1', franchise_name: 'Example Franchise', rate_percent: 10,
  sales_pence: 9000, order_count: 2, refund_pence: 1000, refund_count: 1, excluded_count: 1, through: null, fee_pence: 900,
  rate_source: 'franchise', basis: 'ledger',
};
const move = (id: string, kind: 'order' | 'refund', day: string, pence: number, excluded = false): SalesLineRow => ({
  id, kind, entry_id: Number(id), order_no: 100 + Number(id), reference: `ref-${id}`, customer: `=Parent ${id}`, payment_method: 'Stripe',
  occurred_on: `2026-11-${day}`, amount_pence: pence, excluded, excluded_reason: excluded ? 'Test order' : null,
});
const moves = [move('3', 'refund', '20', 1000), move('1', 'order', '02', 6000), move('2', 'order', '05', 4000), move('4', 'order', '21', 500, true)];
const data = { clubName: 'Onside Coaching', franchiseName: 'Example Franchise', month: '2026-11', lines: [line], transactions: new Map([['m1', moves]]) };

test('ledger rows run in date order with a balance, and leave out what isn’t counted', () => {
  const rows = ledgerRows(line, moves);
  assert.deepEqual(rows.map((r) => r.balancePence), [6000, 10000, 9000, 9000]);
  assert.equal(rows[3]?.counted, false);
  assert.match(rows[3]?.note ?? '', /Not counted: Test order/);
  assert.equal(rows.at(-1)?.balancePence, line.sales_pence);
});

test('statement totals are the database’s figures', () => {
  const totals = statementTotals([line]);
  assert.deepEqual([totals.income, totals.refunds, totals.net, totals.fee, totals.rateLabel], [10000, 1000, 9000, 900, '10%']);
});

test('builds a PDF and a workbook with safe names', () => {
  const pdf = statementPdf(data);
  assert.equal(pdf.subarray(0, 8).toString('latin1'), '%PDF-1.7');
  assert.match(pdf.subarray(-6).toString('latin1'), /%%EOF/);
  const xlsx = statementWorkbook(data);
  assert.equal(xlsx.readUInt32LE(0), 0x04034b50);
  assert.equal(statementFileName(data, 'xlsx'), 'MSF statement - Example Franchise - Example PrimaryClub - 2026-11.xlsx');
  assert.deepEqual(sheetNames(['A/B:C', 'A/B:C', 'x'.repeat(40)]), ['A B C', 'A B C 2', 'x'.repeat(31)]);
  assert.equal(excelDate('2026-11-01'), 46327);
});

test('text is measured and shortened to fit', () => {
  assert.ok(textWidth('£1,234.56', 'regular', 10) > 30);
  const cut = fitText('A very long customer name that will not fit', 'bold', 8, 60);
  assert.ok(cut.endsWith('…') && textWidth(cut, 'bold', 8) <= 60);
});

test('statements are issued on the 1st of the next month and due on the 15th', () => {
  assert.deepEqual(statementDates('2026-11'), { issuedOn: '2026-12-01', dueOn: '2026-12-15' });
  assert.deepEqual(statementDates('2026-12'), { issuedOn: '2027-01-01', dueOn: '2027-01-15' });
});
