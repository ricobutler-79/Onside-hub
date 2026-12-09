import { Fragment as FragmentRows } from 'react';
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import { profitAndLoss } from '@/lib/profit-pl';
import { amountBasisLabels, incomeBasisLabels, lossRuleText, type StatementSnapshot } from '@/lib/profit-share';

/**
 * A published profit share statement as a profit and loss account, drawn only from its stored
 * snapshot so it reads the same forever, whatever changes in the hub afterwards.
 * The PDF download (src/lib/profit-pdf.ts) follows the same layout.
 */
export function ProfitStatement({
  snapshot,
  clubName,
  version,
  publishedAt,
  amendmentReason,
  draft = false,
}: {
  snapshot: StatementSnapshot;
  clubName: string;
  version: number;
  publishedAt: string;
  amendmentReason: string | null;
  /** An unpublished month shown for review: marked on the statement itself so a printout carries it. */
  draft?: boolean;
}) {
  const { terms } = snapshot;
  const pl = profitAndLoss(snapshot);
  const loss = pl.profitPence < 0;
  return (
    <article className={draft ? 'pl is-draft' : 'pl'}>
      {draft && <p className="pl-draft"><strong>Draft for review.</strong> Not confirmed. Figures may change before this statement is published.</p>}
      <header className="pl-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching.png" alt={clubName} width={2048} height={884} />
        <div>
          <h2>Profit share statement</h2>
          <p>Profit and loss · {formatMonth(snapshot.month)}</p>
        </div>
      </header>
      <dl className="pl-meta">
        <div><dt>Prepared for</dt><dd>{snapshot.site}</dd></div>
        <div><dt>From</dt><dd>{clubName}</dd></div>
        <div><dt>{draft ? 'Status' : 'Issued'}</dt><dd>{draft ? 'Draft' : formatDate(publishedAt)}</dd></div>
        <div><dt>Version</dt><dd>{draft ? 'Not issued' : version}</dd></div>
      </dl>

      {amendmentReason && (
        <p className="callout warn"><strong>Revised statement.</strong> {amendmentReason}</p>
      )}

      <div className="pl-tiles">
        <div className="is-in"><span>{incomeBasisLabels[terms.income_basis]}</span><strong>{formatPounds(pl.incomePence)}</strong></div>
        <div className="is-out"><span>Costs</span><strong>{formatPounds(pl.costPence)}</strong></div>
        <div className="is-net"><span>{loss ? 'Loss' : 'Profit'}</span><strong>{formatPounds(pl.profitPence)}</strong></div>
        <div className="is-share"><span>School share at {pl.rate}</span><strong>{formatPounds(pl.schoolSharePence)}</strong></div>
      </div>

      <table className="pl-table">
        <caption className="visually-hidden">Profit and loss for {formatMonth(snapshot.month)}</caption>
        <thead><tr><th scope="col">Income</th><th scope="col">Amount</th></tr></thead>
        <tbody>
          {pl.income.length === 0 && <tr className="is-muted"><td>No income this month</td><td>{formatPounds(0)}</td></tr>}
          {pl.income.map((row, i) => (
            <tr key={`i${i}`}>
              <td>{row.description}{row.date && <small>{formatDate(row.date)}</small>}</td>
              <td>{formatPounds(row.amount_pence)}</td>
            </tr>
          ))}
          <tr className="is-total"><td>Total income</td><td>{formatPounds(pl.incomePence)}</td></tr>
        </tbody>
        {[
          { key: 'running', title: pl.fixed.length ? 'Less running costs' : pl.taxPence == null ? 'Less costs' : 'Less costs before tax', groups: pl.running, subtotal: pl.runningPence, label: 'Running costs' },
          { key: 'fixed', title: 'Less fixed costs', groups: pl.fixed, subtotal: pl.fixedPence, label: 'Fixed costs' },
        ].filter((part) => part.key === 'running' || part.groups.length > 0).map((part) => (
          <FragmentRows key={part.key}>
            <thead><tr><th scope="col">{part.title}{part.key === 'fixed' && <small>charged on the same basis every month</small>}</th><th scope="col">Amount</th></tr></thead>
            <tbody>
              {part.groups.length === 0 && <tr className="is-muted"><td>No costs included</td><td>{formatPounds(0)}</td></tr>}
              {part.groups.flatMap((group) => [
                <tr key={group.category}>
                  <td>{group.category}{pl.itemised && <small>{group.items.length} item{group.items.length === 1 ? '' : 's'}</small>}</td>
                  <td>{formatPounds(group.pence)}</td>
                </tr>,
                ...(pl.itemised ? group.items.map((item, i) => (
                  <tr key={`${group.category}${i}`} className="is-item">
                    <td>{item.description}{item.date && <small>{formatDate(item.date)}</small>}</td>
                    <td>{formatPounds(item.pence)}</td>
                  </tr>
                )) : []),
              ])}
              {part.subtotal != null && <tr className="is-sub"><td>{part.label}</td><td>{formatPounds(part.subtotal)}</td></tr>}
            </tbody>
          </FragmentRows>
        ))}
        <tbody>
          <tr className="is-total">
            <td>{pl.taxPence == null ? 'Total costs' : 'Total costs before tax'}</td>
            <td>{formatPounds(pl.costsBeforeTaxPence ?? pl.costPence)}</td>
          </tr>
        </tbody>
        <tbody className="pl-result">
          {pl.taxPence != null && pl.profitBeforeTaxPence != null && (
            <>
              <tr className="is-strong"><td>Profit before tax</td><td>{formatPounds(pl.profitBeforeTaxPence)}</td></tr>
              <tr><td>Corporation tax allowed for</td><td>−{formatPounds(pl.taxPence)}</td></tr>
            </>
          )}
          <tr className={loss ? 'is-strong is-loss' : 'is-strong'}><td>{loss ? 'Loss for the month' : 'Profit for the month'}</td><td>{formatPounds(pl.profitPence)}</td></tr>
          {pl.showBase && <tr className="is-muted"><td>Share base after the loss rule</td><td>{formatPounds(pl.shareBasePence)}</td></tr>}
        </tbody>
        <tfoot>
          <tr className="pl-share">
            <td><strong>School share</strong><small>{pl.rate} of {formatPounds(pl.shareBasePence)}</small></td>
            <td>{formatPounds(pl.schoolSharePence)}</td>
          </tr>
          <tr className="is-muted"><td>{clubName}’s balance</td><td>{formatPounds(pl.onsidePence)}</td></tr>
        </tfoot>
      </table>

      <h3 className="pl-sub">How this was worked out</h3>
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
