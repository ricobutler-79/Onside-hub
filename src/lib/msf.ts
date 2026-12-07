// What an MSF statement says, worked out once for the screen, the PDF and the spreadsheet.
// Every total and fee is the database's (msf_lines); the app never works out a fee itself.
// Only the running balance is added up here, as a reading aid down the page.
import type { MsfLine, SalesLineRow } from './types.ts';

/** A setting's dates: lines outside them don't count (as in msf_lines). */
export type SettingWindow = { starts_on: string | null; ends_on: string | null };

/** Issued on the 1st of the following month, due by the end of that month (as in v1). */
export function statementDates(month: string) {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return {
    issuedOn: new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10),
    dueOn: new Date(Date.UTC(year, m + 1, 0)).toISOString().slice(0, 10),
  };
}

/** Income before refunds. One-export (ledger) months: sales are net, so add refunds back. */
export const incomeOf = (l: MsfLine) => Number(l.sales_pence) + (l.basis === 'ledger' ? Number(l.refund_pence) : 0);
export const refundsOf = (l: MsfLine) => (l.basis === 'ledger' ? Number(l.refund_pence) : 0);
export const rateOf = (l: MsfLine) => (l.msf_exempt ? 'Exempt' : l.rate_percent == null ? 'No rate' : `${l.rate_percent}%`);

export type LedgerRow = {
  date: string;            // YYYY-MM-DD
  orderNo: number;
  entryId: number | null;
  reference: string;
  customer: string;
  payment: string;
  out: boolean;            // a refund
  amountPence: number;
  balancePence: number;    // running balance after this row
  counted: boolean;
  note: string;
};

/** One setting month as a bank-statement list, in date order with a running balance. */
export function ledgerRows(line: MsfLine, moves: SalesLineRow[], window?: SettingWindow): LedgerRow[] {
  const ledger = line.basis === 'ledger';
  const counts = (m: SalesLineRow) => !m.excluded
    && (!window?.starts_on || m.occurred_on >= window.starts_on)
    && (!window?.ends_on || m.occurred_on <= window.ends_on);
  let balance = 0;
  return [...moves]
    .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on) || (a.entry_id ?? a.order_no) - (b.entry_id ?? b.order_no))
    .map((m) => {
      const counted = counts(m);
      const out = m.kind === 'refund';
      if (counted) balance += out ? (ledger ? -m.amount_pence : 0) : m.amount_pence;
      return {
        date: m.occurred_on, orderNo: m.order_no, entryId: m.entry_id, reference: m.reference, customer: m.customer,
        payment: out ? 'Refund' : m.payment_method, out, amountPence: Number(m.amount_pence), balancePence: balance, counted,
        note: [
          out && !ledger ? 'For reference, already in the order total' : '',
          counted ? '' : `Not counted${m.excluded_reason ? `: ${m.excluded_reason}` : ''}`,
        ].filter(Boolean).join(' · '),
      };
    });
}

export type StatementData = {
  clubName: string;
  franchiseName: string;
  month: string;                              // YYYY-MM
  lines: MsfLine[];
  transactions: Map<string, SalesLineRow[]>;  // by sales_month_id
  windows?: Map<string, SettingWindow>;
};

/** The headline figures across the statement's settings (sums of the database's own figures). */
export function statementTotals(lines: MsfLine[]) {
  const rates = [...new Set(lines.filter((l) => !l.msf_exempt).map((l) => l.rate_percent))];
  const single = lines.length === 1 ? lines[0] : undefined;
  return {
    income: lines.reduce((n, l) => n + incomeOf(l), 0),
    refunds: lines.reduce((n, l) => n + refundsOf(l), 0),
    net: lines.reduce((n, l) => n + Number(l.sales_pence), 0),
    fee: lines.some((l) => l.fee_pence == null) ? null : lines.reduce((n, l) => n + Number(l.fee_pence), 0),
    single,
    oneRate: rates.length === 1 && rates[0] != null ? rates[0] : null,
    rateLabel: single ? rateOf(single) : rates.length === 1 && rates[0] != null ? `${rates[0]}%` : 'See below',
  };
}
