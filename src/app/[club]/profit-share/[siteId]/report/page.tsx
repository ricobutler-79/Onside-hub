import Link from 'next/link';
import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { PrintButton } from '@/components/print-button';
import { ProfitReport, pickReport, type ReportCost, type ReportRow } from '@/components/profit-report';
import { BackLink, PageHeading, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { yearLabel } from '@/lib/report-charts';

export const metadata = { title: 'Profit share report' };

/** Onside's view of the school's report: the same published figures the school sees, nothing more. */
export default async function SiteReportPage({ params, searchParams }: PageProps<{ club: string; siteId: string }>) {
  const { club: slug, siteId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const { data: site } = await supabase.from('sites').select('id, name').eq('org_id', club.id).eq('id', siteId).maybeSingle();
  if (!site) notFound();

  const base = `/${club.slug}/profit-share`;
  const { data } = await supabase.from('profit_share_report').select('*').eq('org_id', club.id).eq('site_id', site.id).order('month');
  const { years, yearStart, rows } = pickReport((data ?? []) as ReportRow[], site.id as string, Number(param(query.year)) || undefined);
  const { data: costData } = yearStart !== undefined
    ? await supabase.from('profit_share_report_costs').select('category, cost_pence').eq('org_id', club.id).eq('site_id', site.id).eq('year_start', yearStart)
    : { data: [] };

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={`${base}/${site.id}`}>{site.name as string}</BackLink>
      <PageHeading eyebrow="Profit share" title="Report for the school" description="Charts to go with the statements. Built from published statements only, so this is exactly what the school sees.">
        {rows.length > 0 && <PrintButton label="Print or save as PDF" />}
      </PageHeading>
      {years.length > 1 && (
        <nav className="tabs no-print" aria-label="Choose a year">
          {years.map((y) => (
            <Link key={y} className="tab" href={`${base}/${site.id}/report?year=${y}`} aria-current={y === yearStart ? 'page' : undefined}>{yearLabel(y)}</Link>
          ))}
        </nav>
      )}
      {rows.length === 0 ? (
        <p className="callout">Nothing is published for {site.name as string} yet. Publish a month’s statement and the report builds itself from it.</p>
      ) : (
        <ProfitReport rows={rows} costs={(costData ?? []) as ReportCost[]} statementHref={(id) => `${base}/statements/${id}`} />
      )}
    </HubShell>
  );
}
