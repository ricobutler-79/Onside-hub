// The management service fee statement: what came in, what was refunded, the net
// income the fee is charged on, and the fee. Used for a whole franchise and for one
// setting, on screen and printed (A4) to save as a PDF and email.
// Every figure comes from msf_lines: the app never works out a fee itself.
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import type { MsfLine } from '@/lib/types';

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
  title = 'Management service fee statement',
}: {
  clubName: string;
  franchiseName: string;
  month: string; // YYYY-MM
  lines: MsfLine[];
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
