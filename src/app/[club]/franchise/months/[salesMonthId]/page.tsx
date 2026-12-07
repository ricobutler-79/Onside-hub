import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileText, Search, Upload } from 'lucide-react';
import { FranchiseSwitcher, franchiseMonth } from '@/components/franchise-switcher';
import { HubShell } from '@/components/hub-shell';
import { OrderStory } from '@/components/msf-statement';
import { BackLink, Flash, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatMonth, formatPounds, formatShortDate } from '@/lib/labels';
import type { MsfLine, SalesLineRow } from '@/lib/types';
import { deleteSalesMonth, setLineExcluded } from '../../actions';

export const metadata = { title: 'Sales and refunds' };

const VIEWS = [
  { key: 'all', label: 'Everything' },
  { key: 'in', label: 'Sales in' },
  { key: 'out', label: 'Refunds' },
  { key: 'credit', label: 'Credits used' },
  { key: 'left', label: 'Left out' },
] as const;
type View = (typeof VIEWS)[number]['key'];

const isCredit = (l: SalesLineRow) => l.kind === 'order' && /credit/i.test(l.payment_method);

/**
 * One setting's month for the finance team: the headline figures, a button to
 * generate the statement, and every sale and refund to analyse. Totals and the
 * fee are the database's (msf_lines); the breakdowns only add up the lines shown.
 */
export default async function SalesMonthPage({ params, searchParams }: PageProps<{ club: string; salesMonthId: string }>) {
  const { club: slug, salesMonthId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const [summaryResult, linesResult] = await Promise.all([
    supabase.from('msf_lines').select('*').eq('org_id', club.id).eq('sales_month_id', salesMonthId).maybeSingle(),
    supabase.from('sales_lines').select('*').eq('sales_month_id', salesMonthId).order('occurred_on').order('order_no'),
  ]);
  const summary = summaryResult.data as MsfLine | null;
  if (!summary) notFound();
  const lines = (linesResult.data ?? []) as SalesLineRow[];
  const month = summary.month.slice(0, 7);
  const siblings = await franchiseMonth(supabase, club.id, summary.franchise_id, month);
  const base = `/${club.slug}/franchise`;
  const here = `${base}/months/${salesMonthId}`;
  const ledger = summary.basis === 'ledger';
  const income = Number(summary.sales_pence) + (ledger ? Number(summary.refund_pence) : 0);

  // Filters
  const view: View = VIEWS.find((v) => v.key === param(query.view))?.key ?? 'all';
  const search = (param(query.q) ?? '').slice(0, 80).trim().toLowerCase();
  const matchesView = (l: SalesLineRow) =>
    view === 'all' ? true
      : view === 'in' ? l.kind === 'order' && !isCredit(l)
        : view === 'out' ? l.kind === 'refund'
          : view === 'credit' ? isCredit(l)
            : l.excluded;
  const shown = lines.filter((l) => matchesView(l)
    && (!search || l.customer.toLowerCase().includes(search) || String(l.order_no) === search));
  const shownIn = shown.filter((l) => l.kind === 'order' && !l.excluded).reduce((n, l) => n + l.amount_pence, 0);
  const shownOut = shown.filter((l) => l.kind === 'refund' && !l.excluded).reduce((n, l) => n + l.amount_pence, 0);
  const viewCount = (key: View) => lines.filter((l) =>
    key === 'all' ? true : key === 'in' ? l.kind === 'order' && !isCredit(l) : key === 'out' ? l.kind === 'refund'
      : key === 'credit' ? isCredit(l) : l.excluded).length;
  const viewHref = (key: View) => {
    const next = new URLSearchParams({ view: key });
    if (search) next.set('q', search);
    return `?${next}`;
  };

  // By payment type
  const byType = [...lines.filter((l) => !l.excluded).reduce((map, l) => {
    const key = l.kind === 'refund' ? 'Refunds' : l.payment_method || 'Not stated';
    const row = map.get(key) ?? { count: 0, pence: 0, out: l.kind === 'refund' };
    row.count += 1;
    row.pence += l.amount_pence;
    return map.set(key, row);
  }, new Map<string, { count: number; pence: number; out: boolean }>())]
    .sort((a, b) => Number(a[1].out) - Number(b[1].out) || b[1].pence - a[1].pence);

  // Every movement on an order, for the refund stories.
  const byOrder = new Map<number, SalesLineRow[]>();
  for (const l of lines) byOrder.set(l.order_no, [...(byOrder.get(l.order_no) ?? []), l]);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <div className="msf-toolbar">
        <BackLink href={`${base}?month=${month}`}>Franchises · {formatMonth(month)}</BackLink>
        <div className="button-row">
          <Link className="button accent small" href={`${here}/statement`}><FileText size={14} aria-hidden="true" /> Statement</Link>
          <Link className="button secondary small" href={`${base}/import?setting=${summary.setting_id}&month=${month}`}><Upload size={14} aria-hidden="true" /> Re-import</Link>
        </div>
      </div>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <FranchiseSwitcher base={base} franchiseId={summary.franchise_id} franchiseName={summary.franchise_name} month={month}
        settings={siblings} currentSettingId={summary.setting_id} />

      <header className="fm-head">
        <h1>{summary.setting_name}</h1>
        <p>{summary.franchise_name} · {formatMonth(month)} · {summary.order_count} orders · {summary.refund_count} refunds</p>
      </header>

      <section className="msf-sums fd-tiles" aria-label="Totals">
        <div><span>Sales in</span><strong>{formatPounds(income)}</strong></div>
        <div className="is-minus"><span>Refunds out</span><strong>−{formatPounds(ledger ? summary.refund_pence : 0)}</strong></div>
        <div className="is-net"><span>Net sales</span><strong>{formatPounds(summary.sales_pence)}</strong></div>
        <div className="is-fee">
          <span>MSF{summary.msf_exempt ? ' (exempt)' : summary.rate_percent == null ? '' : ` at ${summary.rate_percent}%`}</span>
          <strong>{formatPounds(summary.fee_pence)}</strong>
        </div>
      </section>

      <section className="panel fm-types" aria-label="By payment type">
        <ul>
          {byType.map(([type, row]) => (
            <li key={type} className={row.out ? 'is-out' : undefined}>
              <span>{type}</span>
              <small>{row.count}</small>
              <strong>{row.out ? '−' : ''}{formatPounds(row.pence)}</strong>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <div className="filter-bar">
          <form className="search-box" role="search">
            <Search size={16} aria-hidden="true" />
            <label className="visually-hidden" htmlFor="q">Search by name or order number</label>
            <input id="q" name="q" type="search" defaultValue={param(query.q) ?? ''} placeholder="Name or order number" maxLength={80} />
            <input type="hidden" name="view" value={view} />
          </form>
          <div className="chips" role="group" aria-label="Show">
            {VIEWS.map((v) => (
              <Link key={v.key} className="chip" href={viewHref(v.key)} aria-current={view === v.key ? 'true' : undefined}>
                {v.label} <span className="chip-count">{viewCount(v.key)}</span>
              </Link>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="empty">Nothing matches.</p>
        ) : (
          <div className="table-scroll">
            <table className="fm-table">
              <thead>
                <tr><th>Date</th><th>Order</th><th>Name</th><th>Type</th><th>In</th><th>Out</th><th><span className="visually-hidden">Adjust</span></th></tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const out = l.kind === 'refund';
                  return (
                    <tr key={l.id} className={`${out ? 'is-out' : isCredit(l) ? 'is-credit' : 'is-in'}${l.excluded ? ' is-excluded' : ''}`}>
                      <td>{formatShortDate(l.occurred_on)}</td>
                      <td>#{l.order_no}</td>
                      <td>
                        {out ? (
                          <details className="msf-order">
                            <summary>{l.customer}</summary>
                            <OrderStory moves={byOrder.get(l.order_no) ?? [l]} ledger={ledger} counts={(m) => !m.excluded} />
                          </details>
                        ) : l.customer}
                        <span className="fm-sm">#{l.order_no} · {out ? 'Refund' : l.payment_method}</span>
                        {l.excluded && <small>Left out: {l.excluded_reason}</small>}
                      </td>
                      <td>{out ? 'Refund' : l.payment_method}</td>
                      <td>{out ? '' : formatPounds(l.amount_pence)}</td>
                      <td>{out ? formatPounds(l.amount_pence) : ''}</td>
                      <td>
                        <details className="fm-adjust">
                          <summary aria-label={l.excluded ? 'Count it again' : 'Leave out of the fee'}>⋯</summary>
                          <form className="form" action={setLineExcluded}>
                            <input type="hidden" name="club" value={club.slug} />
                            <input type="hidden" name="sales_month_id" value={salesMonthId} />
                            <input type="hidden" name="line_id" value={l.id} />
                            <input type="hidden" name="excluded" value={l.excluded ? 'false' : 'true'} />
                            {!l.excluded && (
                              <label className="field"><span>Reason for leaving out</span><input name="reason" minLength={3} maxLength={300} required /></label>
                            )}
                            <button className={`button ${l.excluded ? 'secondary' : 'danger'} small`} type="submit">
                              {l.excluded ? 'Count it again' : 'Leave out of the fee'}
                            </button>
                          </form>
                        </details>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>{shown.length} shown</td>
                  <td></td>
                  <td>{search || view !== 'all' ? 'Filtered totals' : 'Totals'}</td>
                  <td></td>
                  <td>{formatPounds(shownIn)}</td>
                  <td>{formatPounds(shownOut)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <details className="fm-danger">
        <summary>Remove this import</summary>
        <form className="form" action={deleteSalesMonth}>
          <input type="hidden" name="club" value={club.slug} />
          <input type="hidden" name="sales_month_id" value={salesMonthId} />
          <label className="checkbox">
            <input type="checkbox" name="confirm" required />
            <span>Remove {summary.setting_name}’s {formatMonth(month)} sales from the hub. You can import them again.</span>
          </label>
          <button className="button danger small" type="submit">Remove import</button>
        </form>
      </details>
      {!ledger && <p className="small muted"><Pill>Older import</Pill> Re-import this month from the monthly transactions to see refunds taken off.</p>}
    </HubShell>
  );
}
