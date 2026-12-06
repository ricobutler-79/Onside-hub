import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { PrintButton } from '@/components/print-button';
import { BackLink, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import type { Franchise, MsfLine } from '@/lib/types';

export const metadata = { title: 'MSF statement' };

/** As in v1: issued on the 1st of the following month, due by the end of that month. */
function statementDates(month: string) {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return {
    issuedOn: new Date(Date.UTC(year, m, 1)).toISOString().slice(0, 10),
    dueOn: new Date(Date.UTC(year, m + 1, 0)).toISOString().slice(0, 10),
  };
}

export default async function StatementPage({ params, searchParams }: PageProps<{ club: string; franchiseId: string }>) {
  const { club: slug, franchiseId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const month = param(query.month);
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) notFound();

  const [franchiseResult, linesResult] = await Promise.all([
    supabase.from('franchises').select('id, name').eq('org_id', club.id).eq('id', franchiseId).maybeSingle(),
    supabase.from('msf_lines').select('*').eq('franchise_id', franchiseId).eq('month', `${month}-01`).order('setting_name'),
  ]);
  const franchise = franchiseResult.data as Pick<Franchise, 'id' | 'name'> | null;
  if (!franchise) notFound();
  const lines = (linesResult.data ?? []) as MsfLine[];
  const total = lines.some((l) => l.fee_pence == null) ? null : lines.reduce((n, l) => n + Number(l.fee_pence), 0);
  const { issuedOn, dueOn } = statementDates(month);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <BackLink href={`/${club.slug}/franchise?month=${month}`}>Franchises</BackLink>
      <PageHeading tone="neutral" eyebrow="Management service fee" title={`${franchise.name} · ${formatMonth(month)}`}>
        <PrintButton />
      </PageHeading>

      <Panel title="Statement">
        <article className="panel-body statement">
          <header className="statement-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/onside-coaching.png" alt={club.name} width={2048} height={884} />
            <dl className="facts small">
              <dt>To</dt><dd>{franchise.name}</dd>
              <dt>From</dt><dd>{club.name}</dd>
              <dt>Sales month</dt><dd>{formatMonth(month)}</dd>
              <dt>Issued</dt><dd>{formatDate(issuedOn)}</dd>
              <dt>Due by</dt><dd>{formatDate(dueOn)}</dd>
            </dl>
          </header>

          {lines.length === 0 ? (
            <p className="empty">No sales have been imported for this franchise and month.</p>
          ) : (
            <table className="table">
              <thead>
                <tr><th>Setting</th><th>Orders</th><th>Sales</th><th>Refunds (evidence)</th><th>Rate</th><th>Fee</th></tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.sales_month_id}>
                    <td>{l.setting_name}{l.through && <small>Orders to {formatDate(l.through)}</small>}</td>
                    <td>{l.order_count}</td>
                    <td>{formatPounds(l.sales_pence)}</td>
                    <td>{formatPounds(l.refund_pence)}</td>
                    <td>{l.msf_exempt ? 'Exempt' : l.rate_percent == null ? '—' : `${l.rate_percent}%`}</td>
                    <td>{formatPounds(l.fee_pence)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}><strong>Management service fee due</strong></td>
                  <td><strong>{formatPounds(total)}</strong></td>
                </tr>
              </tfoot>
            </table>
          )}

          <p className="small muted">
            Sales are the order totals recorded on the booking website for the month, which already reflect any refunds.
            Refunds are shown for reference and have not been deducted again. Each setting’s fee is its sales multiplied by
            the rate in force for the month, rounded to the nearest penny.
            {lines.some((l) => l.msf_exempt) && ' Exempt settings: ' + lines.filter((l) => l.msf_exempt).map((l) => `${l.setting_name} (${l.exempt_reason})`).join('; ') + '.'}
          </p>
        </article>
      </Panel>
    </HubShell>
  );
}
