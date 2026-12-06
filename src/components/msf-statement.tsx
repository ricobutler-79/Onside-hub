// The management service fee statement: what came in, what was refunded, the net
// income the fee is charged on, and the fee. Used for a whole franchise and for one
// setting, on screen and printed (A4) to save as a PDF and email.
// Every figure comes from msf_lines: the app never works out a fee itself.
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import type { MsfLine, SalesLineRow } from '@/lib/types';

/** A setting's dates: lines outside them don't count (as in msf_lines). */
export type SettingWindow = { starts_on: string | null; ends_on: string | null };

const dayMonth = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

/** How one order changed during the month: each payment and refund, and where it ended up. */
function OrderStory({ moves, ledger, counts, trailHref }: {
  moves: SalesLineRow[];
  ledger: boolean;
  counts: (m: SalesLineRow) => boolean;
  trailHref?: (orderNo: number) => string;
}) {
  const paid = moves.filter((m) => m.kind === 'order' && counts(m)).reduce((n, m) => n + m.amount_pence, 0);
  const refunded = moves.filter((m) => m.kind === 'refund' && counts(m)).reduce((n, m) => n + m.amount_pence, 0);
  const first = moves[0];
  return (
    <div className="msf-story">
      <ol>
        {moves.map((m) => (
          <li key={m.id} className={`${m.kind === 'refund' ? 'is-out' : 'is-in'}${counts(m) ? '' : ' is-excluded'}`}>
            {dayMonth(m.occurred_on)} · {m.kind === 'refund' ? 'refunded' : 'paid'}{' '}
            <b>{m.kind === 'refund' ? '−' : '+'}{formatPounds(m.amount_pence)}</b>
            {m.kind === 'refund' ? '' : ` · ${m.payment_method}`}
          </li>
        ))}
      </ol>
      <p>
        {paid === 0 && refunded > 0
          ? 'Paid in an earlier month; refunded this month.'
          : `Paid ${formatPounds(paid)}, refunded ${formatPounds(refunded)}: ${ledger ? `${formatPounds(paid - refunded)} counts as income.` : 'the order total already reflects the refund.'}`}
        {trailHref && first && <> <a className="no-print" href={trailHref(first.order_no)}>See it in the money trail</a></>}
      </p>
    </div>
  );
}

/**
 * Every payment and refund for one setting's month, like a bank statement: date,
 * details, paid in, paid out and a running balance, then the totals and the fee.
 * The running balance is only for reading down the page; the totals and the fee
 * shown are the database's (msf_lines).
 */
function Ledger({ line, moves, window, trailHref }: {
  line: MsfLine;
  moves: SalesLineRow[];
  window?: SettingWindow;
  /** Link to an order in the month's money trail, if there's a page for it. */
  trailHref?: (orderNo: number) => string;
}) {
  const ledger = line.basis === 'ledger';
  const counts = (m: SalesLineRow) => !m.excluded
    && (!window?.starts_on || m.occurred_on >= window.starts_on)
    && (!window?.ends_on || m.occurred_on <= window.ends_on);
  const sorted = [...moves].sort((a, b) =>
    a.occurred_on.localeCompare(b.occurred_on) || (a.entry_id ?? a.order_no) - (b.entry_id ?? b.order_no));
  const byOrder = new Map<number, SalesLineRow[]>();
  for (const m of sorted) byOrder.set(m.order_no, [...(byOrder.get(m.order_no) ?? []), m]);
  let balance = 0;
  const income = Number(line.sales_pence) + (ledger ? Number(line.refund_pence) : 0);
  return (
    <table className="msf-ledger">
      <thead>
        <tr><th>Date</th><th>Details</th><th>Paid in</th><th>Paid out</th><th>Balance</th></tr>
      </thead>
      <tbody>
        {sorted.map((m) => {
          const counted = counts(m);
          const out = m.kind === 'refund';
          if (counted) balance += out ? (ledger ? -m.amount_pence : 0) : m.amount_pence;
          return (
            <tr key={m.id} className={`${out ? 'is-out' : 'is-in'}${counted ? '' : ' is-excluded'}`}>
              <td>{dayMonth(m.occurred_on)}</td>
              <td>
                {out ? (
                  // A refund opens to show how its order changed.
                  <details className="msf-order">
                    <summary><span className="msf-ledger-who">#{m.order_no} {m.customer}</span></summary>
                    <OrderStory moves={byOrder.get(m.order_no) ?? [m]} ledger={ledger} counts={counts} trailHref={trailHref} />
                  </details>
                ) : (
                  <span className="msf-ledger-who">#{m.order_no} {m.customer}</span>
                )}
                {(!out || !ledger || !counted) && (
                  <small>
                    {[
                      out ? (ledger ? '' : 'For reference, already in the order total') : m.payment_method,
                      counted ? '' : `Not counted${m.excluded_reason ? `: ${m.excluded_reason}` : ''}`,
                    ].filter(Boolean).join(' · ')}
                  </small>
                )}
              </td>
              <td>{out ? '' : formatPounds(m.amount_pence)}</td>
              <td>{out ? formatPounds(m.amount_pence) : ''}</td>
              <td>{formatPounds(balance)}</td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={2}>Totals · {line.order_count} orders, {line.refund_count} refund{line.refund_count === 1 ? '' : 's'}</td>
          <td>{formatPounds(income)}</td>
          <td>{ledger ? formatPounds(line.refund_pence) : '—'}</td>
          <td>{formatPounds(line.sales_pence)}</td>
        </tr>
        <tr className="msf-ledger-fee">
          <td colSpan={4}>
            MSF {line.msf_exempt ? `(exempt${line.exempt_reason ? `: ${line.exempt_reason}` : ''})` : line.rate_percent == null ? '(no rate set)' : `at ${line.rate_percent}% of net income`}
          </td>
          <td>{formatPounds(line.fee_pence)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** Issued on the 1st of the following month, due by the end of that month (as in v1). */
export function statementDates(month: string) {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return {
    issuedOn: new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10),
    dueOn: new Date(Date.UTC(year, m + 1, 0)).toISOString().slice(0, 10),
  };
}

/** Income before refunds. One-export (ledger) months: sales are net, so add refunds back. */
const incomeOf = (l: MsfLine) => Number(l.sales_pence) + (l.basis === 'ledger' ? Number(l.refund_pence) : 0);
const refundsOf = (l: MsfLine) => (l.basis === 'ledger' ? Number(l.refund_pence) : 0);
const rateOf = (l: MsfLine) => (l.msf_exempt ? 'Exempt' : l.rate_percent == null ? 'No rate' : `${l.rate_percent}%`);

export function MsfStatement({
  clubName,
  franchiseName,
  month,
  lines,
  transactions,
  windows,
  trailHref,
  title = 'Management service fee statement',
}: {
  clubName: string;
  franchiseName: string;
  month: string; // YYYY-MM
  lines: MsfLine[];
  /** Each setting month's lines, by sales_month_id: shown like a bank statement. */
  transactions?: Map<string, SalesLineRow[]>;
  windows?: Map<string, SettingWindow>;
  /** Link to an order in a setting month's money trail. */
  trailHref?: (salesMonthId: string, orderNo: number) => string;
  title?: string;
}) {
  const { issuedOn, dueOn } = statementDates(month);
  const income = lines.reduce((n, l) => n + incomeOf(l), 0);
  const refunds = lines.reduce((n, l) => n + refundsOf(l), 0);
  const net = lines.reduce((n, l) => n + Number(l.sales_pence), 0);
  const fee = lines.some((l) => l.fee_pence == null) ? null : lines.reduce((n, l) => n + Number(l.fee_pence), 0);
  const rates = [...new Set(lines.filter((l) => !l.msf_exempt).map((l) => l.rate_percent))];
  const single = lines.length === 1 ? lines[0] : undefined;
  const olderBasis = lines.some((l) => l.basis !== 'ledger');
  const exempt = lines.filter((l) => l.msf_exempt);

  return (
    <article className="msf-doc">
      <header className="msf-doc-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching.png" alt={clubName} width={2048} height={884} />
        <div className="msf-doc-title">
          <h1>{title}</h1>
          <p>{formatMonth(month)}</p>
        </div>
        <dl className="msf-doc-meta">
          <div><dt>To</dt><dd>{franchiseName}{single ? ` · ${single.setting_name}` : ''}</dd></div>
          <div><dt>From</dt><dd>{clubName}</dd></div>
          <div><dt>Issued</dt><dd>{formatDate(issuedOn)}</dd></div>
          <div><dt>Due by</dt><dd>{formatDate(dueOn)}</dd></div>
        </dl>
      </header>

      {lines.length === 0 ? (
        <p className="empty">No sales have been imported for this month.</p>
      ) : (
        <>
          <section className="msf-sums" aria-label="Summary">
            <div><span>Income</span><strong>{formatPounds(income)}</strong></div>
            <div className="is-minus"><span>Refunds</span><strong>−{formatPounds(refunds)}</strong></div>
            <div className="is-net"><span>Net income</span><strong>{formatPounds(net)}</strong></div>
            <div className="is-fee">
              <span>MSF due{rates.length === 1 && rates[0] != null ? ` at ${rates[0]}%` : ''}</span>
              <strong>{formatPounds(fee)}</strong>
            </div>
          </section>

          {!single && (
            <table className="msf-table">
              <thead>
                <tr><th>Setting</th><th>Income</th><th>Refunds</th><th>Net income</th><th>Rate</th><th>MSF</th></tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.sales_month_id}>
                    <td>{l.setting_name}<small>{l.order_count} orders{l.through ? ` · to ${formatDate(l.through)}` : ''}</small></td>
                    <td>{formatPounds(incomeOf(l))}</td>
                    <td>{refundsOf(l) ? `−${formatPounds(refundsOf(l))}` : '—'}</td>
                    <td>{formatPounds(l.sales_pence)}</td>
                    <td>{rateOf(l)}</td>
                    <td><strong>{formatPounds(l.fee_pence)}</strong></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{formatPounds(income)}</td>
                  <td>{refunds ? `−${formatPounds(refunds)}` : '—'}</td>
                  <td>{formatPounds(net)}</td>
                  <td></td>
                  <td><strong>{formatPounds(fee)}</strong></td>
                </tr>
              </tfoot>
            </table>
          )}

          {single && (
            <p className="msf-doc-line">
              {single.order_count} orders{single.through ? ` to ${formatDate(single.through)}` : ''} ·
              {' '}{single.refund_count} refund{single.refund_count === 1 ? '' : 's'} · rate {rateOf(single)}
              {single.rate_source === 'setting' ? ' (this setting’s own rate)' : ''}
            </p>
          )}

          {transactions && lines.map((l) => (
            <section key={l.sales_month_id} className="msf-section">
              <h2>
                <span>{single ? 'Transactions' : l.setting_name}</span>
                <small>{formatMonth(month)}</small>
              </h2>
              <Ledger line={l} moves={transactions.get(l.sales_month_id) ?? []} window={windows?.get(l.setting_id)}
                trailHref={trailHref && ((orderNo) => trailHref(l.sales_month_id, orderNo))} />
            </section>
          ))}

          <footer className="msf-doc-foot">
            <p>
              Income is every payment taken on the booking website for the month: card, admin orders, Tax-Free Childcare,
              childcare vouchers and credit families used to pay. Refunds paid out in the month are deducted. The management
              service fee is charged on net income at the rate in force for the month, rounded to the nearest penny.
              {olderBasis && ' For months imported from the orders table, income is the order totals, which already reflect refunds.'}
              {exempt.length > 0 && ` No fee for: ${exempt.map((l) => `${l.setting_name}${l.exempt_reason ? ` (${l.exempt_reason})` : ''}`).join('; ')}.`}
            </p>
            <p>Please pay by {formatDate(dueOn)}. Questions about this statement: contact the Onside office.</p>
          </footer>
        </>
      )}
    </article>
  );
}
