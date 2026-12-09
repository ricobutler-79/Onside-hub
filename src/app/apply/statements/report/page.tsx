import Link from 'next/link';
import { ApplicantShell } from '@/components/applicant-shell';
import { PrintButton } from '@/components/print-button';
import { ProfitReport, pickReport, type Attendance, type ReportCost, type ReportRow } from '@/components/profit-report';
import { BackLink, PageHeading, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { yearLabel } from '@/lib/report-charts';

export const metadata = { title: 'Profit share report' };

/** A school contact's charts. Row level security returns only their site's published, current statements. */
export default async function SchoolReportPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  const { data } = await supabase.from('profit_share_report').select('*').order('month');
  const { sites, siteId, years, yearStart, rows } = pickReport((data ?? []) as ReportRow[], param(query.site), Number(param(query.year)) || undefined);
  const { data: costData } = siteId && yearStart !== undefined
    ? await supabase.from('profit_share_report_costs').select('category, cost_pence').eq('site_id', siteId).eq('year_start', yearStart)
    : { data: [] };
  const { data: attendance } = siteId && yearStart !== undefined
    ? await supabase.rpc('governors_attendance', { p_site: siteId, p_year: yearStart })
    : { data: null };
  const link = (site: string, year: number) => `/apply/statements/report?site=${site}&year=${year}`;

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <PageHeading tone="neutral" eyebrow="Profit share" title="Report for governors">
        {rows.length > 0 && <PrintButton label="Print or save as PDF" />}
      </PageHeading>
      {(sites.length > 1 || years.length > 1) && siteId && (
        <nav className="tabs no-print" aria-label="Choose a report">
          {sites.length > 1 && sites.map((s) => (
            <Link key={s.id} className="tab" href={link(s.id, yearStart ?? 0)} aria-current={s.id === siteId ? 'page' : undefined}>{s.name}</Link>
          ))}
          {years.length > 1 && years.map((y) => (
            <Link key={y} className="tab" href={link(siteId, y)} aria-current={y === yearStart ? 'page' : undefined}>{yearLabel(y)}</Link>
          ))}
        </nav>
      )}
      {rows.length === 0 ? (
        <p className="callout">There are no published statements yet. The report appears here as soon as the first one is published.</p>
      ) : (
        <ProfitReport rows={rows} costs={(costData ?? []) as ReportCost[]} statementHref={(id) => `/apply/statements/${id}`} attendance={attendance as Attendance | null} />
      )}
    </ApplicantShell>
  );
}
