// Reads the two monthly exports copied from the booking website (ported from
// Onside Hub v1's monthly-sales-import, with the same rules and test cases):
//
//  1. Orders table   — "Booking ref  Name  Total  Discount  Payment type  Cancelled  refunded  Created"
//     Sales are the displayed order Totals, which already reflect refunds.
//  2. Transactions ledger — "Date  Order  Reference  Payment  Name  In  Out" with Sum/Total footer.
//     Only refunds are kept, as evidence. Rows must add up to the footer.
//
// Both accept tab-separated rows (copied from a table) or space-separated text.

export type SalesLine = {
  kind: 'order' | 'refund';
  entry_id: number | null;
  order_no: number;
  reference: string;
  customer: string;
  payment_method: string;
  occurred_on: string; // YYYY-MM-DD
  amount_pence: number; // refunds are positive
};

const HEADINGS = {
  orders: 'booking ref name total discount payment type cancelled refunded created',
  ledger: 'date order reference payment name in out',
} as const;
type Source = keyof typeof HEADINGS;

export const PAYMENT_METHODS = ['Stripe', 'Admin order', 'Tax Free Childcare', 'Childcare vouchers', 'Not stated'] as const;

const MONEY = '[-£]?[£-]?[\\d,]+(?:\\.\\d{1,2})?';
const ORDER_LINE = new RegExp(
  `^(\\d+)\\s+(\\S+)\\s+(.+?)\\s+(${MONEY})\\s+${MONEY}(?:\\s+(.*?))?\\s+(\\d{1,2}[-/]\\d{1,2}[-/]\\d{3,4})$`,
);
const LEDGER_LINE = new RegExp(
  `^(\\d+)\\s+(\\S+)\\s+(\\d+)\\s+(?:(\\S+)\\s+)?(Refund|Stripe|Admin order|Tax Free Childcare|Childcare vouchers)\\s+(.+?)\\s+(${MONEY})$`,
  'i',
);

function cleanLine(line: string): string {
  return line.replace(/^(?:﻿|&#x20;|&nbsp;| +)+/i, '').replace(/ /g, ' ').replace(/\\\s*$/, '');
}

/** Which export a heading line belongs to, if either. */
export function exportKind(line: string): Source | undefined {
  const heading = cleanLine(line)
    .trim()
    .toLowerCase()
    .replace(/^(?:#|id|order id|entry id|order number)\s+/, '')
    .replace(/\s+/g, ' ');
  if (heading === HEADINGS.orders) return 'orders';
  if (heading === HEADINGS.ledger) return 'ledger';
  return undefined;
}

function sourceRows(raw: string, month: string, source: Source): string[] {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Choose a valid month.');
  if (raw.length > 2_000_000) throw new Error('Copy one setting and one month at a time.');
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(cleanLine)
    .filter((line) => line.trim() && !/^(?:Check all|Export)$/i.test(line.trim()));
  if (exportKind(lines[0] ?? '') !== source) {
    throw new Error(
      source === 'orders'
        ? 'Copy the order sales table starting with Booking ref, Name and Total.'
        : 'Copy the monthly transactions table starting with Date, Order and Reference.',
    );
  }
  return lines.slice(1);
}

/** "£1,234.56", "-£5", "6.25" → pence. Null if it isn't a money amount. */
export function parsePence(value: string): number | null {
  const raw = value.trim().replace(/^£\s*-\s*/, '-£').replace(/£\s+/g, '£');
  if (!/^-?£?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(raw)) return null;
  const negative = raw.startsWith('-');
  const [whole = '0', fraction = ''] = raw.replace(/^-/, '').replace(/^£/, '').replaceAll(',', '').split('.');
  const pence = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(pence) || pence > 1_000_000_000) return null;
  return negative ? -pence : pence;
}

function amount(value: string, label: string): number {
  const pence = parsePence(value);
  if (pence === null) throw new Error(`${label} must contain a valid amount in pounds and pence.`);
  return pence;
}

function rowDate(value: string, month: string, label: string, corrections?: string[]): string {
  const match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{3,4})$/.exec(value);
  if (!match) throw new Error(`Check the date on ${label}. Use DD-MM-YYYY.`);
  const [, d = '', m = '', y = ''] = match;
  const year = month.slice(0, 4);
  const mm = m.padStart(2, '0');
  // The website sometimes cuts the last digit off the year; accept it only when it
  // clearly matches the chosen month, and report the correction.
  if (y.length === 3 && !(corrections && year.startsWith(y) && mm === month.slice(5))) {
    throw new Error(`The year is incomplete on ${label}. Check the original export.`);
  }
  const date = `${y.length === 3 ? year : y}-${mm}-${d.padStart(2, '0')}`;
  const check = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 10) !== date) {
    throw new Error(`Check the date on ${label}.`);
  }
  if (date.slice(0, 7) !== month) {
    throw new Error(`${label} is dated ${value}, outside the selected month. Check the month or the source rows.`);
  }
  if (y.length === 3) corrections!.push(`${label} shows “${value}”. The selected month gives ${date.split('-').reverse().join('-')}.`);
  return date;
}

function uniqueId(id: string, seen: Set<string>, label: string, line: number): void {
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id))) throw new Error(`Check the ${label.toLowerCase()} number on line ${line}.`);
  if (seen.has(id)) throw new Error(`${label} ${id} appears twice. Copy each row once.`);
  seen.add(id);
}

/** Orders table → one line per order; sales are the order Totals. */
export function readOrders(raw: string, month: string): { orders: SalesLine[]; corrections: string[] } {
  const seen = new Set<string>();
  const corrections: string[] = [];
  const orders: SalesLine[] = [];
  for (const [index, line] of sourceRows(raw, month, 'orders').entries()) {
    const cells = line.trimStart().split('\t').map((cell) => cell.trim());
    // The first data cell is an order number under a blank column heading.
    const fields =
      cells.length >= 9
        ? [cells[0], cells[1], cells[2], cells[3], cells[5], cells[8]]
        : cells.length === 1
          ? ORDER_LINE.exec(line.trim())?.slice(1)
          : null;
    if (!fields || !fields[5]) {
      throw new Error(`Check order sales line ${index + 2}. Include the order number, Total and Created date.`);
    }
    const [id = '', reference = '', name = '', total = '', method, created = ''] = fields;
    uniqueId(id, seen, 'Order', index + 2);
    const payment = PAYMENT_METHODS.find((p) => p.toLowerCase() === (method || 'Not stated').toLowerCase());
    if (!payment) throw new Error(`Check the payment type on order ${id}. Copy the table with its original columns.`);
    orders.push({
      kind: 'order',
      entry_id: null,
      order_no: Number(id),
      reference: reference.slice(0, 100),
      customer: name.slice(0, 200),
      payment_method: payment,
      occurred_on: rowDate(created, month, `Order ${id}`, corrections),
      amount_pence: amount(total, `Total for order ${id}`),
    });
  }
  if (!orders.length) throw new Error('Include at least one order below the order sales headings.');
  return { orders, corrections };
}

/** Transactions ledger → refund lines only, after checking the rows add up to the footer. */
export function readLedger(raw: string, month: string): { refunds: SalesLine[]; transactionCount: number } {
  const seen = new Set<string>();
  const refunds: SalesLine[] = [];
  let incoming = 0;
  let outgoing = 0;
  let expectedIn: number | undefined;
  let expectedOut: number | undefined;
  let expectedNet: number | undefined;

  for (const [index, line] of sourceRows(raw, month, 'ledger').entries()) {
    const text = line.trim();
    if (/^(Sum|Total)\b/i.test(text)) {
      const [label = '', ...values] = text.replace(/£\s+(?=[\d-])/g, '£').split(/\s+/);
      if (label.toLowerCase() === 'sum' && values.length === 2 && expectedIn === undefined) {
        expectedIn = amount(values[0]!, 'Sum In');
        expectedOut = Math.abs(amount(values[1]!, 'Sum Out'));
      } else if (label.toLowerCase() === 'total' && values.length === 1 && expectedNet === undefined) {
        expectedNet = amount(values[0]!, 'Ledger total');
      } else {
        throw new Error('Check the Sum and Total lines in the monthly transactions table.');
      }
      continue;
    }

    const cells = line.trimStart().split('\t').map((cell) => cell.trim());
    let entry: string, date: string, order: string, reference: string, payment: string, name: string;
    let moneyIn: string, moneyOut: string;
    if (cells.length >= 7) {
      [entry = '', date = '', order = '', reference = '', payment = '', name = '', moneyIn = '', moneyOut = ''] = cells;
    } else {
      const match = cells.length === 1 ? LEDGER_LINE.exec(text) : null;
      if (!match) throw new Error(`Check monthly transactions line ${index + 2}. Copy the row with its In and Out columns.`);
      [, entry = '', date = '', order = '', reference = '', payment = '', name = ''] = match;
      const isRefund = payment.toLowerCase() === 'refund';
      moneyIn = isRefund ? '' : match[7]!;
      moneyOut = isRefund ? match[7]! : '';
    }
    uniqueId(entry, seen, 'Transaction', index + 2);
    const isoDate = rowDate(date, month, `Transaction ${entry}`);
    const inPence = moneyIn ? amount(moneyIn, `In for transaction ${entry}`) : 0;
    const outPence = moneyOut ? Math.abs(amount(moneyOut, `Out for transaction ${entry}`)) : 0;
    if ((!moneyIn && !moneyOut) || inPence < 0) throw new Error(`Check the In and Out amounts on transaction ${entry}.`);
    incoming += inPence;
    outgoing += outPence;
    if (payment.toLowerCase() === 'refund') {
      if (!/^\d+$/.test(order) || !moneyOut || inPence !== 0 || outPence <= 0) {
        throw new Error(`Refund ${entry} needs an order number and a refund amount in Out.`);
      }
      refunds.push({
        kind: 'refund',
        entry_id: Number(entry),
        order_no: Number(order),
        reference: (reference || '').slice(0, 100),
        customer: name.slice(0, 200),
        payment_method: 'Refund',
        occurred_on: isoDate,
        amount_pence: outPence,
      });
    }
  }
  if (!seen.size && (expectedIn !== 0 || expectedOut !== 0)) {
    throw new Error('Include the transaction rows or the export’s zero Sum line.');
  }
  if (
    (expectedIn !== undefined && (incoming !== expectedIn || outgoing !== expectedOut)) ||
    (expectedNet !== undefined && incoming - outgoing !== expectedNet)
  ) {
    throw new Error('The transaction rows do not match the ledger footer. Copy all rows and check the Sum and Total lines.');
  }
  return { refunds, transactionCount: seen.size };
}

/** Both exports for one setting and month, ready for import_sales_month(). */
export function readMonth(ordersRaw: string, ledgerRaw: string, month: string) {
  const { orders, corrections } = readOrders(ordersRaw, month);
  const { refunds, transactionCount } = readLedger(ledgerRaw, month);
  return {
    lines: [...orders, ...refunds],
    corrections,
    summary: {
      orderCount: orders.length,
      salesPence: orders.reduce((sum, o) => sum + o.amount_pence, 0),
      refundCount: refunds.length,
      refundPence: refunds.reduce((sum, r) => sum + r.amount_pence, 0),
      transactionCount,
    },
  };
}

// ---------------------------------------------------------------------------
// One-export import: the monthly transactions table on its own.
//
//   "Date  Order  Order date  Reference  Payment  Name  In  Out" (current website), or the
//   older "Date  Order  Reference  Payment  Name  In  Out", each row starting with its entry
//   number, then "Sum £in -£out" and "Total £net" lines.
//
// Every row is kept as its own line, so finance can follow the money: payments (In,
// including refund credit and account credit used to pay) are 'order' lines and
// "Refund" rows (Out) are 'refund' lines, each with its entry number and order number.
// MSF is charged on net income: payments in minus refunds out (worked out in msf_lines).
// The rows must add up to the Sum and Total lines, and the month is read from the dates.
// ---------------------------------------------------------------------------

const LEDGER_HEADINGS = {
  current: 'date order order date reference payment name in out',
  older: 'date order reference payment name in out',
} as const;

const TX_DATE = '\\d{1,2}[-/]\\d{1,2}[-/]\\d{4}';
const CURRENT_LINE = new RegExp(
  `^(\\d+)\\s+(${TX_DATE})\\s+(\\d+)\\s+(${TX_DATE})\\s+(\\S+)\\s+(Refund credit|Account credit|Refund|Stripe|Admin order|Tax Free Childcare|Childcare vouchers)\\s+(.+?)\\s+(${MONEY})$`,
  'i',
);

export type TransactionsMonth = {
  month: string; // YYYY-MM
  /** 'ledger': every payment and refund. 'orders': the orders table, whose Totals are already net of refunds. */
  basis: 'ledger' | 'orders';
  /** Anything put right while reading (e.g. a year the website cut short), to show finance. */
  corrections: string[];
  lines: SalesLine[];
  summary: {
    transactionCount: number;
    orderCount: number;
    paymentsPence: number;
    refundCount: number;
    refundPence: number;
    netPence: number;
  };
};

function headingOf(line: string): keyof typeof LEDGER_HEADINGS | 'orders' | undefined {
  const heading = cleanLine(line).trim().toLowerCase().replace(/^(?:#|id|entry id)\s+/, '').replace(/\s+/g, ' ');
  if (heading === LEDGER_HEADINGS.current) return 'current';
  if (heading === LEDGER_HEADINGS.older) return 'older';
  if (heading === HEADINGS.orders) return 'orders';
  return undefined;
}

const isoFrom = (value: string, label: string): string => {
  const match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(value.trim());
  if (!match) throw new Error(`Check the date on ${label}. Use DD-MM-YYYY.`);
  const [, d = '', m = '', y = ''] = match;
  const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const check = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 10) !== date) throw new Error(`Check the date on ${label}.`);
  return date;
};

/** The monthly transactions export on its own → sales lines for one month. */
export function readTransactions(raw: string): TransactionsMonth {
  if (raw.length > 2_000_000) throw new Error('Copy one setting and one month at a time.');
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').map(cleanLine)
    .filter((line) => line.trim() && !/^(?:Check all|Export)$/i.test(line.trim()));

  // Anything copied above the table (page titles, buttons) is skipped.
  const start = lines.findIndex((line) => headingOf(line) !== undefined);
  const format = start >= 0 ? headingOf(lines[start]!) : undefined;
  if (format === 'orders') return readOrdersOnly(lines.slice(start));
  if (!format) {
    // The other booking system: numbered rows with no headings, ending in a Totals line.
    if (lines.some((line) => INVOICE_START.test(line))) return readInvoiceList(lines);
    throw new Error('Copy the whole Monthly transactions table, starting with its headings (Date, Order, … In, Out). The numbered list ending in Totals, or the orders table starting with Booking ref, also work.');
  }

  const seen = new Set<string>();
  const payments: SalesLine[] = [];
  const refunds: SalesLine[] = [];
  let incoming = 0;
  let outgoing = 0;
  let expectedIn: number | undefined;
  let expectedOut: number | undefined;
  let expectedNet: number | undefined;
  let month: string | undefined;

  for (const [index, line] of lines.slice(start + 1).entries()) {
    const lineNo = index + 2;
    const text = line.trim();
    if (/^(Sum|Total)\b/i.test(text)) {
      const [label = '', ...values] = text.replace(/£\s+(?=[\d-])/g, '£').split(/\s+/);
      if (label.toLowerCase() === 'sum' && values.length === 2 && expectedIn === undefined) {
        expectedIn = amount(values[0]!, 'Sum In');
        expectedOut = Math.abs(amount(values[1]!, 'Sum Out'));
      } else if (label.toLowerCase() === 'total' && values.length === 1 && expectedNet === undefined) {
        expectedNet = amount(values[0]!, 'Total');
      } else {
        throw new Error('Check the Sum and Total lines at the bottom of the table.');
      }
      continue;
    }

    const cells = line.trimStart().split('\t').map((cell) => cell.trim());
    let entry = '', date = '', order = '', reference = '', payment = '', name = '', moneyIn = '', moneyOut = '';
    if (format === 'current' && cells.length >= 8) {
      [entry = '', date = '', order = '', , reference = '', payment = '', name = '', moneyIn = '', moneyOut = ''] = cells;
    } else if (format === 'older' && cells.length >= 7) {
      [entry = '', date = '', order = '', reference = '', payment = '', name = '', moneyIn = '', moneyOut = ''] = cells;
    } else {
      const match = format === 'current' ? CURRENT_LINE.exec(text) : LEDGER_LINE.exec(text);
      if (!match) throw new Error(`Check line ${lineNo} of the transactions. Copy the row with its In and Out columns.`);
      if (format === 'current') {
        [, entry = '', date = '', order = '', , reference = '', payment = '', name = ''] = match;
        [moneyIn, moneyOut] = payment.toLowerCase() === 'refund' ? ['', match[8]!] : [match[8]!, ''];
      } else {
        [, entry = '', date = '', order = '', reference = '', payment = '', name = ''] = match;
        [moneyIn, moneyOut] = payment.toLowerCase() === 'refund' ? ['', match[7]!] : [match[7]!, ''];
      }
    }

    if (!/^\d+$/.test(entry) || !/^\d+$/.test(order)) throw new Error(`Check line ${lineNo}: it needs its entry and order numbers.`);
    // One payment can be split across methods under the same entry number.
    const key = `${entry}|${payment.toLowerCase()}|${moneyIn}|${moneyOut}`;
    if (seen.has(key)) throw new Error(`Entry ${entry} appears twice. Copy each row once.`);
    seen.add(key);

    const isoDate = isoFrom(date, `transaction ${entry}`);
    if (!month) month = isoDate.slice(0, 7);
    else if (isoDate.slice(0, 7) !== month) {
      throw new Error(`Transaction ${entry} is in a different month. Export one month at a time.`);
    }

    const inPence = moneyIn ? amount(moneyIn, `In for transaction ${entry}`) : 0;
    const outPence = moneyOut ? Math.abs(amount(moneyOut, `Out for transaction ${entry}`)) : 0;
    if ((!moneyIn && !moneyOut) || inPence < 0) throw new Error(`Check the In and Out amounts on transaction ${entry}.`);
    incoming += inPence;
    outgoing += outPence;

    if (outPence > 0 || payment.toLowerCase() === 'refund') {
      if (inPence !== 0 || outPence <= 0) throw new Error(`Refund ${entry} needs its amount in Out.`);
      refunds.push({
        kind: 'refund', entry_id: Number(entry), order_no: Number(order), reference: reference.slice(0, 100),
        customer: name.slice(0, 200), payment_method: 'Refund', occurred_on: isoDate, amount_pence: outPence,
      });
      continue;
    }
    payments.push({
      kind: 'order', entry_id: Number(entry), order_no: Number(order), reference: reference.slice(0, 100),
      customer: name.slice(0, 200), payment_method: (payment || 'Not stated').slice(0, 40), occurred_on: isoDate,
      amount_pence: inPence,
    });
  }

  if (!seen.size || !month) throw new Error('Include the transaction rows below the headings.');
  if (expectedIn === undefined || expectedNet === undefined) {
    throw new Error('Include the Sum and Total lines at the bottom of the table, so the rows can be checked.');
  }
  if (incoming !== expectedIn || outgoing !== expectedOut || incoming - outgoing !== expectedNet) {
    throw new Error('The rows don’t add up to the Sum and Total lines. Copy every row, from the headings to Total.');
  }

  return {
    month,
    basis: 'ledger',
    corrections: [],
    lines: [...payments, ...refunds],
    summary: {
      transactionCount: seen.size,
      orderCount: new Set(payments.map((p) => p.order_no)).size,
      paymentsPence: incoming,
      refundCount: refunds.length,
      refundPence: outgoing,
      netPence: incoming - outgoing,
    },
  };
}

// ---------------------------------------------------------------------------
// The second booking system's monthly list. It has no headings. Each entry is copied as
// five lines, because some cells hold a line break:
//
//   "1 <tab> 03/11/2026 <tab>"                      row number and date
//   "19978125"                                      customer account number
//   "2138-01"                                       invoice reference (order 2138)
//   "0 <tab> Name - Setting - Term [- Edit] <tab>"  description; one tab after it means the
//                                                   amount is in the first money column, two
//                                                   tabs the second
//   "10"                                            the amount
//
// and it ends "Totals <tab> first <tab> second" then the net figure on its own line.
// Which money column is In and which is Out is worked out from that footer (net = In − Out),
// and the rows must add up to all three figures, so a wrong reading can't be imported.
// ---------------------------------------------------------------------------

const INVOICE_START = /^\s*(\d+)\t\s*(\d{1,2}[-/]\d{1,2}[-/]\d{4})\s*$/;

function readInvoiceList(lines: string[]): TransactionsMonth {
  const first = lines.findIndex((line) => INVOICE_START.test(line));
  const totalsAt = lines.findIndex((line) => /^\s*Totals\b/i.test(line));
  if (totalsAt < 0 || totalsAt < first) {
    throw new Error('Include the Totals line and the figure under it at the bottom of the list, so the rows can be checked.');
  }
  const footer = lines[totalsAt]!.trim().split(/\s+/).slice(1);
  const netText = (lines[totalsAt + 1] ?? '').trim();
  if (footer.length !== 2 || !netText) {
    throw new Error('Check the Totals line: it needs its two totals and the net figure on the line below.');
  }
  const totals: [number, number] = [amount(footer[0]!, 'First total'), amount(footer[1]!, 'Second total')];
  const net = amount(netText, 'Net total');
  // The In column is the one the net figure is taken from.
  const inColumn = totals[1] - totals[0] === net ? 1 : totals[0] - totals[1] === net ? 0 : -1;
  if (inColumn < 0) throw new Error('The Totals line doesn’t add up to the net figure under it. Copy the list again.');

  type Row = { entry: string; date: string; rest: string[] };
  const rows: Row[] = [];
  for (const line of lines.slice(first, totalsAt)) {
    const start = INVOICE_START.exec(line);
    if (start) rows.push({ entry: start[1]!, date: start[2]!, rest: [] });
    else rows.at(-1)?.rest.push(line);
  }

  const seen = new Set<string>();
  let firstSum = 0;
  let secondSum = 0;
  const payments: SalesLine[] = [];
  const refunds: SalesLine[] = [];
  let month: string | undefined;
  for (const { entry, date, rest } of rows) {
    const label = `row ${entry}`;
    if (seen.has(entry)) throw new Error(`Row ${entry} appears twice. Copy each row once.`);
    seen.add(entry);
    const descAt = rest.findIndex((line) => line.includes('\t'));
    if (descAt < 1) throw new Error(`Check ${label}: copy it with its reference, description and amount.`);
    const reference = rest[descAt - 1]!.trim();
    const [, description = '', ...after] = rest[descAt]!.split('\t').map((cell) => cell.trim());
    // The amount is either in one of the cells after the description, or on the next line.
    const filled = after.findIndex((cell) => cell !== '');
    const column = filled >= 0 ? filled : after.length - 1;
    const value = filled >= 0 ? after[filled]! : (rest[descAt + 1] ?? '').trim();
    if (!description || !value || (column !== 0 && column !== 1)) {
      throw new Error(`Check ${label}: copy it with its reference, description and amount.`);
    }
    const pence = amount(value, `The amount on ${label}`);
    if (pence < 0) throw new Error(`Check the amount on ${label}.`);
    const order = /^\d+/.exec(reference)?.[0];
    if (!order || !Number.isSafeInteger(Number(order))) throw new Error(`Check the reference on ${label}.`);

    const isoDate = isoFrom(date, label);
    if (!month) month = isoDate.slice(0, 7);
    else if (isoDate.slice(0, 7) !== month) throw new Error(`Row ${entry} is in a different month. Copy one month at a time.`);

    if (column === 0) firstSum += pence;
    else secondSum += pence;
    const common = {
      entry_id: Number(entry), order_no: Number(order), reference: reference.slice(0, 100),
      customer: description.slice(0, 200), occurred_on: isoDate, amount_pence: pence,
    };
    if (column === inColumn) payments.push({ kind: 'order', payment_method: 'Not stated', ...common });
    else refunds.push({ kind: 'refund', payment_method: 'Refund', ...common });
  }

  if (!rows.length || !month) throw new Error('Include the numbered rows above the Totals line.');
  if (firstSum !== totals[0] || secondSum !== totals[1]) {
    throw new Error('The rows don’t add up to the Totals line. Copy every row, from row 1 to the figure under Totals.');
  }
  const incoming = inColumn === 0 ? firstSum : secondSum;
  const outgoing = inColumn === 0 ? secondSum : firstSum;
  return {
    month,
    basis: 'ledger',
    corrections: [],
    lines: [...payments, ...refunds],
    summary: {
      transactionCount: rows.length,
      orderCount: new Set(payments.map((p) => p.order_no)).size,
      paymentsPence: incoming,
      refundCount: refunds.length,
      refundPence: outgoing,
      netPence: incoming - outgoing,
    },
  };
}

// ---------------------------------------------------------------------------
// Back-up import: the orders table on its own ("Booking ref  Name  Total … Created"), for when
// the monthly transactions can't be exported. Each order is one line at its displayed Total,
// which the website has already reduced for refunds, so there are no separate refund lines and
// the month is imported on the 'orders' basis. There is no footer to check the rows against;
// the import page shows the count and total to compare with the website. The month is read
// from the Created dates.
// ---------------------------------------------------------------------------

function readOrdersOnly(lines: string[]): TransactionsMonth {
  const dated = lines.slice(1).map((line) => /(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s*$/.exec(line.trim())).find(Boolean);
  if (!dated) throw new Error('Include the Created date on each order, so the month can be read.');
  const month = `${dated[3]}-${dated[2]!.padStart(2, '0')}`;
  const { orders, corrections } = readOrders(lines.join('\n'), month);
  const total = orders.reduce((sum, order) => sum + order.amount_pence, 0);
  return {
    month,
    basis: 'orders',
    corrections,
    lines: orders,
    summary: { transactionCount: orders.length, orderCount: orders.length, paymentsPence: total, refundCount: 0, refundPence: 0, netPence: total },
  };
}
