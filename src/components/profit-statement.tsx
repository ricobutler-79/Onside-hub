import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import {
  amountBasisLabels,
  formatBps,
  incomeBasisLabels,
  lossRuleText,
  type StatementSnapshot,
} from '@/lib/profit-share';

/**
 * A published profit share statement, drawn only from its stored snapshot so it
 * reads the same forever, whatever changes in the hub afterwards.
 */
export function ProfitStatement({
  snapshot,
  clubName,
  version,
  publishedAt,
  amendmentReason,
}: {
  snapshot: StatementSnapshot;
  clubName: string;
  version: number;
  publishedAt: string;
  amendmentReason: string | null;
}) {
  const { terms, totals } = snapshot;
  const showBase = totals.share_base_pence !== totals.profit_pence;
  return (
    <article className="panel-body statement">
      <header className="statement-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching.png" alt={clubName} width={2048} height={884} />
        <dl className="facts small">
          <dt>Setting</dt><dd>{snapshot.site}</dd>
          <dt>Month</dt><dd>{formatMonth(snapshot.month)}</dd>
          <dt>Issued</dt><dd>{formatDate(publishedAt)}</dd>
          <dt>Version</dt><dd>{version}</dd>
        </dl>
      </header>

      {amendmentReason && (
        <p className="callout warn"><strong>Revised statement.</strong> {amendmentReason}</p>
      )}

      <div className="stat-row">
        <div className="stat"><span>{incomeBasisLabels[terms.income_basis]}</span><strong>{formatPounds(totals.income_pence)}</strong></div>
        <div className="stat"><span>Included costs</span><strong>{formatPounds(totals.cost_pence)}</strong></div>
        <div className="stat"><span>Profit</span><strong>{formatPounds(totals.profit_pence)}</strong></div>
        <div className="stat">
          <span>School share</span><strong>{formatPounds(totals.school_share_pence)}</strong>
          <small>{formatBps(terms.school_share_bps)} of the share base</small>
        </div>
      </div>

      <table className="table">
        <caption className="visually-hidden">Income and included costs</caption>
        <thead><tr><th>Income</th><th>Amount</th></tr></thead>
        <tbody>
          {snapshot.income.map((row, i) => (
            <tr key={`i${i}`}>
              <td>{row.description}{row.date && <small>{formatDate(row.date)}</small>}</td>
              <td>{formatPounds(row.amount_pence)}</td>
            </tr>
          ))}
        </tbody>
        <thead><tr><th>{terms.cost_visibility === 'itemised' ? 'Costs' : 'Costs by category'}</th><th>Amount</th></tr></thead>
        <tbody>
          {snapshot.costs.length === 0 ? (
            <tr><td>No costs included</td><td>{formatPounds(0)}</td></tr>
          ) : (
            snapshot.costs.map((row, i) => (
              <tr key={`c${i}`}>
                <td>
                  {row.description}
                  {terms.cost_visibility === 'itemised' && <small>{row.category}{row.date ? ` · ${formatDate(row.date)}` : ''}</small>}
                </td>
                <td>{formatPounds(row.amount_pence)}</td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr><td>Income less costs</td><td>{formatPounds(totals.profit_pence)}</td></tr>
          {showBase && <tr><td>Share base after the loss rule</td><td>{formatPounds(totals.share_base_pence)}</td></tr>}
          <tr>
            <td><strong>School share</strong> ({formatPounds(totals.share_base_pence)} × {formatBps(terms.school_share_bps)})</td>
            <td><strong>{formatPounds(totals.school_share_pence)}</strong></td>
          </tr>
          <tr><td>Onside’s balance</td><td>{formatPounds(totals.onside_pence)}</td></tr>
        </tfoot>
      </table>

      <dl className="facts small">
        <dt>Income basis</dt><dd>{incomeBasisLabels[terms.income_basis]}</dd>
        <dt>Figures entered</dt><dd>{amountBasisLabels[terms.amount_basis]}</dd>
        <dt>Agreement from</dt><dd>{formatMonth(terms.starts_month)}</dd>
        <dt>Losses</dt><dd>{lossRuleText(terms.loss_rule)}</dd>
        {terms.agreement_note && (<><dt>Agreed calculation</dt><dd>{terms.agreement_note}</dd></>)}
        {snapshot.school_note && (<><dt>A note from {clubName}</dt><dd>{snapshot.school_note}</dd></>)}
      </dl>

      <p className="small muted">
        Half pennies are rounded away from zero once, on the school share. This statement records the agreed share;
        it isn’t a confirmation of payment.
      </p>
    </article>
  );
}
