import Link from 'next/link';
import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatDateTime, formatMonth, formatPounds } from '@/lib/labels';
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
  const summary = summaryResult.data as MsfLine | null;
  if (!summary) notFound();
  const lines = (linesResult.data ?? []) as SalesLineRow[];
  const month = summary.month.slice(0, 7);
  const base = `/${club.slug}/franchise`;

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
                <td>
                  {l.excluded ? (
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
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <BackLink href={`${base}?month=${month}`}>Franchises · {formatMonth(month)}</BackLink>
      <PageHeading
        tone="neutral"
        eyebrow={summary.franchise_name}
        title={`${summary.setting_name} · ${formatMonth(month)}`}
        description={`Imported ${formatDateTime(summary.imported_at)}`}
      >
        <Link className="button secondary" href={`${base}/import?month=${month}&setting=${summary.setting_id}`}>Re-import</Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="stat-row spaced">
        <div className="stat"><span>MSF</span><strong>{formatPounds(summary.fee_pence)}</strong>
          <small>{summary.msf_exempt ? `Exempt: ${summary.exempt_reason}` : summary.rate_percent == null ? 'No rate set for this month' : `${summary.rate_percent}% of sales`}</small>
        </div>
        <div className="stat"><span>Sales</span><strong>{formatPounds(summary.sales_pence)}</strong><small>{summary.order_count} orders</small></div>
        <div className="stat"><span>Refunds (evidence only)</span><strong>{formatPounds(summary.refund_pence)}</strong><small>{summary.refund_count} refunds</small></div>
        <div className="stat"><span>Left out</span><strong>{summary.excluded_count}</strong><small>Including any outside the setting’s dates</small></div>
      </div>

      <Panel title="Orders" description="Sales are these order totals.">{table('order')}</Panel>
      <Panel title="Refunds" description="Evidence only: already reflected in the order totals.">{table('refund')}</Panel>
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
