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

// ------------------------------------------------ one-export (transactions) ----
import { readTransactions } from './sales-import.ts';

const T = (...cells: string[]) => cells.join('\t');
const currentExport = [
  '',
  'Check all',
  'Export',
  T('Date', 'Order', 'Order date', 'Reference', 'Payment', 'Name', 'In', 'Out'),
  ' ' + T('623', '01-11-2026', '307', '01-11-2026', 'ref-a', 'Stripe', 'Parent One', '83.5', ''),
  ' ' + T('642', '01-11-2026', '316', '01-11-2026', 'ref-b', 'Stripe', 'Parent Two', '26', ''),
  ' ' + T('643', '01-11-2026', '316', '01-11-2026', 'ref-b', 'Refund credit', 'Parent Two', '11.5', ''),
  ' ' + T('657', '02-11-2026', '323', '02-11-2026', 'ref-c', 'Refund', 'Parent Three', '', '13'),
  ' ' + T('682', '03-11-2026', '305', '30-10-2026', 'ref-d', 'Refund', 'Parent Four', '', '6.5'),
  ' ' + T('816', '12-11-2026', '397', '11-11-2026', 'ref-e', 'Admin order', 'Parent Five', '0', ''),
  ' ' + T('959', '26-11-2026', '480', '26-11-2026', 'ref-f', 'Tax Free Childcare', 'Parent Six', '2', ''),
  ' ' + T('959', '26-11-2026', '480', '26-11-2026', 'ref-f', 'Refund credit', 'Parent Six', '6.5', ''),
  ' ' + T('967', '27-11-2026', '484', '27-11-2026', 'ref-g', 'Account credit', 'Parent Seven', '6.5', ''),
  T('Sum', '£136.00', '-£19.50'),
  T('Total', '£116.50'),
  '',
].join('\n');

test('reads the current transactions export on its own, every row kept', () => {
  const result = readTransactions(currentExport);
  assert.equal(result.month, '2026-11');
  assert.equal(result.summary.paymentsPence, 13600);
  assert.equal(result.summary.refundPence, 1950);
  assert.equal(result.summary.netPence, 11650);
  assert.equal(result.summary.refundCount, 2);
  assert.equal(result.summary.orderCount, 5); // 307, 316, 397, 480, 484
  assert.equal(result.lines.filter((l) => l.kind === 'order').length, 7);
  const credit = result.lines.find((l) => l.entry_id === 643);
  assert.equal(credit?.payment_method, 'Refund credit');
  assert.equal(credit?.order_no, 316);
  // A refund this month for an order placed last month is still this month's refund.
  assert.ok(result.lines.some((l) => l.kind === 'refund' && l.order_no === 305 && l.occurred_on === '2026-11-03'));
});

test('a split payment under one entry number is fine; the same row twice is not', () => {
  const twice = currentExport.replace(
    T('Sum', '£136.00', '-£19.50'),
    ' ' + T('967', '27-11-2026', '484', '27-11-2026', 'ref-g', 'Account credit', 'Parent Seven', '6.5', '') + '\n' + T('Sum', '£142.50', '-£19.50'),
  ).replace(T('Total', '£116.50'), T('Total', '£123.00'));
  assert.throws(() => readTransactions(twice), /appears twice/);
});

test('rows must add up to the Sum and Total lines', () => {
  assert.throws(() => readTransactions(currentExport.replace('£116.50', '£116.00')), /don’t add up/);
  assert.throws(() => readTransactions(currentExport.replace(/Sum.*\n/, '').replace(/Total.*\n/, '')), /Sum and Total/);
});

test('says what to paste when it can’t tell what was pasted', () => {
  assert.throws(() => readTransactions('just some text'), /starting with its headings/);
});

test('one month at a time', () => {
  const mixed = currentExport.replace(' ' + T('967', '27-11-2026'), ' ' + T('967', '01-12-2026'));
  assert.throws(() => readTransactions(mixed), /different month/);
});

test('the older transactions layout still works', () => {
  const older = [
    T('Date', 'Order', 'Reference', 'Payment', 'Name', 'In', 'Out'),
    T('10', '05-11-2026', '200', 'r1', 'Stripe', 'Parent', '20', ''),
    T('11', '06-11-2026', '200', 'r1', 'Refund', 'Parent', '', '5'),
    T('Sum', '£20.00', '-£5.00'),
    T('Total', '£15.00'),
  ].join('\n');
  assert.equal(readTransactions(older).summary.netPence, 1500);
});

// The second booking system: no headings, five lines per row, Totals footer.
const invoiceList = [
  '1\t03/11/2026\t', '19970001', '2138-01', '0\tChild A - Example Primary - Autumn Term 2 - Edit\t', '10',
  '2\t01/11/2026\t', '19970002', '2186-01', '0\tChild B - Example Primary - Autumn Term 2\t\t', '203',
  '3\t30/11/2026\t', '19970002', '2186-01', '0\tChild B - Example Primary - Autumn Term 2 - Edit\t', '4.75',
  '4\t02/11/2026\t', '19970003', '2195-01', '0\tChild C, Child D - Example Primary - Autumn Term 2 - Edit\t\t', '1382.5',
  'Totals\t14.75\t1585.5', '1570.75',
].join('\n');

test('reads the second booking system’s list, working out In and Out from its Totals', () => {
  const result = readTransactions(invoiceList);
  assert.equal(result.month, '2026-11');
  assert.equal(result.basis, 'ledger');
  assert.equal(result.summary.transactionCount, 4);
  assert.equal(result.summary.paymentsPence, 158550);
  assert.equal(result.summary.refundPence, 1475);
  assert.equal(result.summary.netPence, 157075);
  assert.equal(result.summary.orderCount, 2);
  assert.deepEqual(result.lines[0], {
    kind: 'order', payment_method: 'Not stated', entry_id: 2, order_no: 2186, reference: '2186-01',
    customer: 'Child B - Example Primary - Autumn Term 2', occurred_on: '2026-11-01', amount_pence: 20300,
  });
  assert.equal(result.lines.filter((l) => l.kind === 'refund').length, 2);
});

test('the second list must add up and include its Totals', () => {
  assert.throws(() => readTransactions(invoiceList.replace('\n203\n', '\n204\n')), /don’t add up/);
  assert.throws(() => readTransactions(invoiceList.replace(/Totals[\s\S]*$/, '')), /Totals line/);
  assert.throws(() => readTransactions(invoiceList.replace('1570.75', '1500')), /net figure/);
  assert.throws(() => readTransactions(invoiceList.replace('2\t01/11/2026', '2\t01/12/2026')), /different month/);
});

// Back-up: the orders table pasted on its own.
const ordersOnly = [
  'Booking ref\tName\tTotal\tDiscount\tPayment type\tCancelled\trefunded\tCreated\t',
  ' 109\t1bc0ae96...\tParent A\t9.5\t0\tStripe\t\t\t19-11-2026\t',
  ' 106\t7ebaaf82...\tParent B\t19\t0\t\t\t\t16-11-2026\t',
  ' 103\t791d19a4...\tParent C\t47.5\t0\tStripe\t\t\t12-11-2026\t',
].join('\n');

test('reads the orders table on its own as a back-up, on the orders basis', () => {
  const result = readTransactions(ordersOnly);
  assert.equal(result.month, '2026-11');
  assert.equal(result.basis, 'orders');
  assert.deepEqual(result.summary, { transactionCount: 3, orderCount: 3, paymentsPence: 7600, refundCount: 0, refundPence: 0, netPence: 7600 });
  assert.deepEqual(result.lines[1], {
    kind: 'order', entry_id: null, order_no: 106, reference: '7ebaaf82...', customer: 'Parent B',
    payment_method: 'Not stated', occurred_on: '2026-11-16', amount_pence: 1900,
  });
});

test('an order with no Created date, or in another month, stops the back-up import', () => {
  assert.throws(() => readTransactions(`${ordersOnly}\n 94\t858b76c0...\tParent D\t57\t0\tStripe`), /Check order sales line 5/);
  assert.throws(() => readTransactions(`${ordersOnly}\n 90\t00000000...\tParent E\t57\t0\tStripe\t\t\t30-10-2026\t`), /outside the selected month/);
});
