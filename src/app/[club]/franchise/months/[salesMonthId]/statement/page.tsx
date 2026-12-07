import { FileDown, FileSpreadsheet } from 'lucide-react';
import { notFound } from 'next/navigation';
import { FranchiseSwitcher, franchiseMonth } from '@/components/franchise-switcher';
import { HubShell } from '@/components/hub-shell';
import { MsfStatement, type SettingWindow } from '@/components/msf-statement';
import { PrintButton } from '@/components/print-button';
import { BackLink, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import type { MsfLine, SalesLineRow } from '@/lib/types';

export const metadata = { title: 'MSF statement' };

/** One setting's statement for one month: the document sent to the franchise (print or save as PDF). */
export default async function SettingStatementPage({ params }: PageProps<{ club: string; salesMonthId: string }>) {
  const { club: slug, salesMonthId } = await params;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const [summaryResult, linesResult] = await Promise.all([
    supabase.from('msf_lines').select('*').eq('org_id', club.id).eq('sales_month_id', salesMonthId).maybeSingle(),
    supabase.from('sales_lines').select('*').eq('sales_month_id', salesMonthId),
  ]);
  const summary = summaryResult.data as MsfLine | null;
  if (!summary) notFound();
  const { data: setting } = await supabase.from('franchise_settings').select('starts_on, ends_on').eq('id', summary.setting_id).maybeSingle();
  const month = summary.month.slice(0, 7);
  const analysis = `/${club.slug}/franchise/months/${salesMonthId}`;
  const siblings = await franchiseMonth(supabase, club.id, summary.franchise_id, month);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <div className="msf-toolbar no-print">
        <BackLink href={analysis}>{summary.setting_name} · sales and refunds</BackLink>
        <div className="button-row">
          <a className="button accent small" href={`${analysis}/statement/download?format=pdf`} download><FileDown size={14} aria-hidden="true" /> Download PDF</a>
          <a className="button secondary small" href={`${analysis}/statement/download?format=xlsx`} download><FileSpreadsheet size={14} aria-hidden="true" /> Download Excel</a>
          <PrintButton label="Print" />
        </div>
      </div>
      <FranchiseSwitcher base={`/${club.slug}/franchise`} franchiseId={summary.franchise_id} franchiseName={summary.franchise_name} month={month}
        settings={siblings} currentSettingId={summary.setting_id} to="statement" />
      <MsfStatement
        clubName={club.name}
        franchiseName={summary.franchise_name}
        month={month}
        lines={[summary]}
        transactions={new Map([[summary.sales_month_id, (linesResult.data ?? []) as SalesLineRow[]]])}
        windows={setting ? new Map([[summary.setting_id, setting as SettingWindow]]) : undefined}
        trailHref={(_, orderNo) => `${analysis}?view=all&q=${orderNo}`}
      />
    </HubShell>
  );
}
