import Link from 'next/link';
import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, Panel, Pill, param, type PageProps } from '@/components/ui';
import { MsfStatement, type SettingWindow } from '@/components/msf-statement';
import { PrintButton } from '@/components/print-button';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatDateTime, formatMonth, formatPounds, formatShortDate } from '@/lib/labels';
import type { MsfLine, SalesLineRow } from '@/lib/types';
import { setLineExcluded } from '../../actions';

export const metadata = { title: 'Setting month' };

export default async function SalesMonthPage({ params, searchParams }: PageProps<{ club: string; salesMonthId: string }>) {
  const { club: slug, salesMonthId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const [summaryResult, linesResult] = await Promise.all([
    supabase.from('msf_lines').select('*').eq('org_id', club.id).eq('sales_month_id', salesMonthId).maybeSingle(),
    supabase.from('sales_lines').select('*').eq('sales_month_id', salesMonthId).order('occurred_on').order('order_no'),
  ]);
  const settingResult = summaryResult.data
    ? await supabase.from('franchise_settings').select('id, starts_on, ends_on').eq('id', (summaryResult.data as MsfLine).setting_id).maybeSingle()
    : { data: null };
  const summary = summaryResult.data as MsfLine | null;
  if (!summary) notFound();
  const lines = (linesResult.data ?? []) as SalesLineRow[];
  const month = summary.month.slice(0, 7);
  const base = `/${club.slug}/franchise`;

  const exclude = (l: SalesLineRow) => l.excluded ? (
    <form action={setLineExcluded}>
      <Hidden club={club.slug} month={salesMonthId} line={l.id} excluded="false" />
      <Pill tone="warn">Left out</Pill>
      <small>{l.excluded_reason}</small>
      <button className="button secondary small" type="submit">Count it again</button>
    </form>
  ) : (
    <details className="inline-edit">
      <summary>Leave out</summary>
      <form className="form" action={setLineExcluded}>
        <Hidden club={club.slug} month={salesMonthId} line={l.id} excluded="true" />
        <label className="field"><span>Reason</span><input name="reason" minLength={3} maxLength={300} required /></label>
        <button className="button danger small" type="submit">Leave out</button>
      </form>
    </details>
  );

  // The money trail (one-export months): every movement, grouped by order.
  const ledger = summary.basis === 'ledger';
  const isCredit = (l: SalesLineRow) => /credit/i.test(l.payment_method);
  const orders = [...lines.reduce((map, l) => map.set(l.order_no, [...(map.get(l.order_no) ?? []), l]), new Map<number, SalesLineRow[]>())]
    .map(([orderNo, moves]) => {
      const counted = moves.filter((m) => !m.excluded);
      const inPence = counted.filter((m) => m.kind === 'order').reduce((n, m) => n + m.amount_pence, 0);
      const outPence = counted.filter((m) => m.kind === 'refund').reduce((n, m) => n + m.amount_pence, 0);
      return {
        orderNo,
        moves,
        customer: moves[0]?.customer ?? '',
        first: moves[0]?.occurred_on ?? '',
        inPence,
        outPence,
        flagged: moves.some((m) => m.kind === 'refund' || isCredit(m) || m.excluded),
      };
    })
    .sort((a, b) => a.first.localeCompare(b.first) || a.orderNo - b.orderNo);
  const flaggedCount = orders.filter((o) => o.flagged).length;
  const trailView = param(query.trail) === 'all' ? 'all' : flaggedCount > 0 ? 'flagged' : 'all';
  const search = (param(query.q) ?? '').slice(0, 80).trim().toLowerCase();
  const shown = orders.filter((o) => (trailView === 'all' || o.flagged)
    && (!search || o.customer.toLowerCase().includes(search) || String(o.orderNo) === search));
  const trailHref = (view: string) => {
    const next = new URLSearchParams({ trail: view });
    if (search) next.set('q', search);
    return `?${next}`;
  };

  const table = (kind: 'order' | 'refund') => {
    const rows = lines.filter((l) => l.kind === kind);
    if (!rows.length) return <p className="empty">None.</p>;
    return (
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr><th>Date</th><th>{kind === 'order' ? 'Order' : 'Entry / order'}</th><th>Name</th><th>Payment</th><th>Amount</th><th></th></tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className={l.excluded ? 'muted' : undefined}>
                <td>{formatDate(l.occurred_on)}</td>
                <td>
                  {kind === 'refund' && l.entry_id ? `${l.entry_id} / ` : ''}{l.order_no}
                  {l.reference && <small>{l.reference}</small>}
                </td>
                <td>{l.customer}</td>
                <td>{l.payment_method}</td>
                <td>{formatPounds(l.amount_pence)}</td>
                <td>{exclude(l)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <div className="msf-toolbar no-print">
        <BackLink href={`${base}?month=${month}`}>Franchises · {formatMonth(month)}</BackLink>
        <div className="button-row">
          <PrintButton label="Print or save as PDF" />
          <Link className="button secondary small" href={`${base}/import?month=${month}&setting=${summary.setting_id}`}>Re-import</Link>
        </div>
      </div>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <MsfStatement clubName={club.name} franchiseName={summary.franchise_name} month={month} lines={[summary]}
        transactions={new Map([[summary.sales_month_id, lines]])}
        windows={settingResult.data ? new Map([[summary.setting_id, settingResult.data as SettingWindow]]) : undefined}
        trailHref={(_, orderNo) => `?trail=all&q=${orderNo}#order-${orderNo}`} />
      <p className="small muted msf-imported no-print">
        Imported {formatDateTime(summary.imported_at)}
        {summary.excluded_count > 0 ? ` · ${summary.excluded_count} ${summary.excluded_count === 1 ? 'entry' : 'entries'} left out of the fee` : ''}
      </p>

      {ledger ? (
        <details className="panel trail-panel" open={Boolean(search || param(query.trail))}>
          <summary className="trail-summary">
            <span>
              <strong>Money trail</strong>
              <small>{lines.length} transactions · {orders.length} orders · {flaggedCount} with refunds or credits</small>
            </span>
            <span className="trail-toggle" aria-hidden="true">Show</span>
          </summary>
          <div className="filter-bar">
            <form className="search-box" role="search">
              <label className="visually-hidden" htmlFor="q">Search by name or order number</label>
              <input id="q" name="q" type="search" defaultValue={search} placeholder="Name or order number" maxLength={80} />
              <input type="hidden" name="trail" value={trailView} />
            </form>
            <div className="chips" role="group" aria-label="Show">
              <Link className="chip" href={trailHref('flagged')} aria-current={trailView === 'flagged' ? 'true' : undefined}>
                Refunds and credits ({flaggedCount})
              </Link>
              <Link className="chip" href={trailHref('all')} aria-current={trailView === 'all' ? 'true' : undefined}>
                All orders ({orders.length})
              </Link>
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="empty">{search ? 'No orders match.' : 'No refunds or credits this month.'}</p>
          ) : (
            <ul className="trail">
              {shown.map((o) => (
                <li key={o.orderNo} className="trail-order" id={`order-${o.orderNo}`}>
                  <div className="trail-head">
                    <span className="trail-who"><strong>#{o.orderNo}</strong> {o.customer}</span>
                    <span className="trail-net">{formatPounds(o.inPence - o.outPence)}</span>
                  </div>
                  <ul className="trail-moves">
                    {o.moves.map((m) => (
                      <li key={m.id} className={`${m.kind === 'refund' ? 'is-out' : isCredit(m) ? 'is-credit' : 'is-in'}${m.excluded ? ' is-excluded' : ''}`}
                        title={m.entry_id ? `Entry ${m.entry_id}` : undefined}>
                        <span className="trail-date">{formatShortDate(m.occurred_on)}</span>
                        <span className="trail-what">{m.kind === 'refund' ? 'Refund' : m.payment_method}{m.excluded ? ' · left out' : ''}</span>
                        <span className="trail-amount">{m.kind === 'refund' ? '−' : '+'}{formatPounds(m.amount_pence)}</span>
                      </li>
                    ))}
                  </ul>
                  <details className="trail-adjust no-print">
                    <summary>Adjust</summary>
                    <ul>
                      {o.moves.map((m) => (
                        <li key={m.id}>
                          <span>
                            {formatShortDate(m.occurred_on)} · {m.kind === 'refund' ? 'Refund' : m.payment_method} · {formatPounds(m.amount_pence)}
                            {m.entry_id ? ` · entry ${m.entry_id}` : ''}
                          </span>
                          {exclude(m)}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <p className="small muted panel-body">
            Refund credit and account credit are balances a family already held with you, used to pay for a booking. They’re
            counted as income, as in the booking website’s own Sum and Total. The original export is kept with the import.
          </p>
        </details>
      ) : (
        <>
          <Panel title="Orders" description="Sales are these order totals.">{table('order')}</Panel>
          <Panel title="Refunds" description="Evidence only: already reflected in the order totals.">{table('refund')}</Panel>
        </>
      )}
    </HubShell>
  );
}

function Hidden({ club, month, line, excluded }: { club: string; month: string; line: string; excluded: string }) {
  return (
    <>
      <input type="hidden" name="club" value={club} />
      <input type="hidden" name="sales_month_id" value={month} />
      <input type="hidden" name="line_id" value={line} />
      <input type="hidden" name="excluded" value={excluded} />
    </>
  );
}
