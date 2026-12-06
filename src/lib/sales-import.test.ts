// Run with: npm run test:unit
// Cases carried over from Onside Hub v1 (tests/report-import.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportKind, parsePence, readLedger, readMonth, readOrders } from './sales-import.ts';

const orderHead = 'Booking ref\tName\tTotal\tDiscount\tPayment type\tCancelled\trefunded\tCreated';
const ledgerHead = 'Date\tOrder\tReference\tPayment\tName\tIn\tOut';
const orderSource = [
  orderHead,
  '103\tcccc...\tCustomer Three\t£68.75\t£5.00\tStripe\t\t\t12-11-2026',
  '102\tbbbb...\tCustomer Two\t6.25\t0\t\t\t\t11-11-2026',
  '101\taaaa...\tCustomer One\t0\t0\tStripe\t\t\t10-11-202',
].join('\n');
const ledgerSource = [
  ledgerHead,
  '38\t01-11-2026\t101\taaaa\tStripe\tCustomer One\t6.25\t',
  '39\t11-11-2026\t101\taaaa\tRefund\tCustomer One\t\t6.25',
  '40\t11-11-2026\t102\tbbbb\tAdmin order\tCustomer Two\t6.25\t',
  'Sum\t£12.50\t-£6.25',
  'Total\t£6.25',
].join('\n');

test('sales are the displayed order totals; ledger refunds are evidence only', () => {
  const { lines, summary, corrections } = readMonth(orderSource, ledgerSource, '2026-11');
  assert.deepEqual(
    [summary.orderCount, summary.salesPence, summary.refundCount, summary.refundPence, summary.transactionCount],
    [3, 7500, 1, 625, 3],
  );
  assert.deepEqual(
    lines.filter((l) => l.kind === 'refund').map((r) => [r.entry_id, r.order_no, r.occurred_on, r.amount_pence]),
    [[39, 101, '2026-11-11', 625]],
  );
  assert.match(corrections[0]!, /Order 101.*10-11-2026/);
});

test('space-separated copies read the same as tab-separated ones', () => {
  assert.deepEqual(readOrders(orderSource.replaceAll('\t', ' '), '2026-11'), readOrders(orderSource, '2026-11'));
  assert.deepEqual(readLedger(ledgerSource.replaceAll('\t', ' '), '2026-11'), readLedger(ledgerSource, '2026-11'));
});

test('export headings are recognised', () => {
  assert.equal(exportKind(ledgerHead), 'ledger');
  assert.equal(exportKind(orderHead), 'orders');
  assert.equal(exportKind('Activity Mon Tue Wed Thu Fri Weekly'), undefined);
});

test('partial, shifted, repeated or out-of-period rows are rejected', () => {
  assert.throws(() => readOrders(orderSource.replace('12-11-2026', '31-11-2026'), '2026-11'), /date on Order 103/);
  assert.throws(() => readOrders(orderSource.replace('12-11-2026', '12-10-2026'), '2026-11'), /outside the selected month/);
  assert.throws(() => readOrders(orderSource.replace('10-11-202', '10-11-199'), '2026-11'), /year is incomplete/);
  assert.throws(() => readOrders(orderSource.replace('£68.75', ''), '2026-11'), /Total for order 103/);
  assert.throws(() => readOrders(orderSource.replace('102\t', '101\t'), '2026-11'), /appears twice/);
  assert.throws(() => readLedger(ledgerSource.replace('39\t', '38\t'), '2026-11'), /appears twice/);
  assert.throws(() => readLedger(ledgerSource.replace('One\t\t6.25', 'One\t6.25\t'), '2026-11'), /Refund 39/);
  assert.throws(() => readLedger(ledgerSource.replace('£12.50', '£20.00'), '2026-11'), /ledger footer/);
  assert.throws(() => readLedger(orderSource, '2026-11'), /monthly transactions table/);
  assert.deepEqual(readLedger(`${ledgerHead}\nSum\t£0\t£0\nTotal\t£0`, '2026-11'), { refunds: [], transactionCount: 0 });
});

test('several refunds for one order are kept; other outgoing payments are ignored', () => {
  const source = [
    ledgerHead,
    '1\t06-11-2026\t93\tref\tRefund\tCustomer\t\t2',
    '2\t07-11-2026\t93\tref\tRefund\tCustomer\t\t-£1.50',
    '3\t07-11-2026\t93\tref\tFee\tCustomer\t\t£1.75',
    '4\t07-11-2026\t102\tref\tVoucher\tCustomer\t£10.00\t',
    'Sum\t£10\t-£5.25',
    'Total\t£4.75',
  ].join('\r\n');
  assert.deepEqual(readLedger(source, '2026-11').refunds.map((r) => [r.order_no, r.amount_pence]), [[93, 200], [93, 150]]);
});

test('money amounts are read exactly in pence', () => {
  assert.equal(parsePence('£1,234.56'), 123456);
  assert.equal(parsePence('-£5'), -500);
  assert.equal(parsePence('£ - 1.5'), -150);
  assert.equal(parsePence('6.2'), 620);
  assert.equal(parsePence('12.345'), null);
  assert.equal(parsePence('abc'), null);
});
