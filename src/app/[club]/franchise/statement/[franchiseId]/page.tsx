import { FileDown, FileSpreadsheet } from 'lucide-react';
import { notFound } from 'next/navigation';
import { FranchiseSwitcher, franchiseMonth } from '@/components/franchise-switcher';
import { HubShell } from '@/components/hub-shell';
import { MsfStatement } from '@/components/msf-statement';
import { PrintButton } from '@/components/print-button';
import { BackLink, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import type { Franchise, MsfLine, SalesLineRow } from '@/lib/types';

export const metadata = { title: 'MSF statement' };

/** A franchise's statement for one month: every setting, ready to print or save as a PDF and email. */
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

  // Every transaction for those setting months, for the bank-statement pages.
  const monthIds = lines.map((l) => l.sales_month_id);
  const [movesResult, settingsResult] = monthIds.length
    ? await Promise.all([
        supabase.from('sales_lines')
          .select('id, sales_month_id, kind, entry_id, order_no, reference, customer, payment_method, occurred_on, amount_pence, excluded, excluded_reason')
          .in('sales_month_id', monthIds).limit(20000),
        supabase.from('franchise_settings').select('id, starts_on, ends_on').in('id', lines.map((l) => l.setting_id)),
      ])
    : [{ data: [] }, { data: [] }];
  const transactions = new Map<string, SalesLineRow[]>();
  for (const m of (movesResult.data ?? []) as (SalesLineRow & { sales_month_id: string })[]) {
    transactions.set(m.sales_month_id, [...(transactions.get(m.sales_month_id) ?? []), m]);
  }
  const windows = new Map(((settingsResult.data ?? []) as { id: string; starts_on: string | null; ends_on: string | null }[])
    .map((w) => [w.id, w]));

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <div className="msf-toolbar no-print">
        <BackLink href={`/${club.slug}/franchise?month=${month}`}>Franchises</BackLink>
        <div className="button-row">
          <a className="button accent small" href={`/${club.slug}/franchise/statement/${franchise.id}/download?month=${month}&format=pdf`} download><FileDown size={14} aria-hidden="true" /> Download PDF</a>
          <a className="button secondary small" href={`/${club.slug}/franchise/statement/${franchise.id}/download?month=${month}&format=xlsx`} download><FileSpreadsheet size={14} aria-hidden="true" /> Download Excel</a>
          <PrintButton label="Print" />
        </div>
      </div>
      <FranchiseSwitcher base={`/${club.slug}/franchise`} franchiseId={franchise.id} franchiseName={franchise.name} month={month}
        settings={await franchiseMonth(supabase, club.id, franchise.id, month)} />
      <MsfStatement clubName={club.name} franchiseName={franchise.name} month={month} lines={lines} transactions={transactions} windows={windows}
        trailHref={(monthId, orderNo) => `/${club.slug}/franchise/months/${monthId}?view=all&q=${orderNo}`} />
    </HubShell>
  );
}
