import Link from 'next/link';
import { LinkPending } from '@/components/link-pending';
import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { PrintButton } from '@/components/print-button';
import { ProfitReport, pickReport, type Attendance, type ReportCost, type ReportRow } from '@/components/profit-report';
import { BackLink, PageHeading, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { loadHubSchoolNav } from '@/lib/school-nav';
import { SchoolNav } from '@/components/school-nav';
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
  const published = (data ?? []) as ReportRow[];
  // Finance can also look ahead: the same report with months that are not published yet.
  const { data: ahead } = await supabase.rpc('profit_share_report_preview', { p_site: site.id });
  const withDrafts = ((ahead ?? []) as (ReportRow & { is_preview: boolean; month: string })[])
    .map((r) => ({ ...r, statement_id: r.statement_id ?? `preview:${r.month.slice(0, 7)}` }));
  const hasDrafts = withDrafts.some((r) => r.is_preview);
  const preview = hasDrafts && (param(query.preview) === '1' || published.length === 0);
  const { years, yearStart, rows } = pickReport(preview ? withDrafts : published, site.id as string, Number(param(query.year)) || undefined);
  const { data: costData } = yearStart === undefined ? { data: [] }
    : preview
      ? await supabase.rpc('profit_share_report_costs_preview', { p_site: site.id })
      : await supabase.from('profit_share_report_costs').select('category, cost_pence').eq('org_id', club.id).eq('site_id', site.id).eq('year_start', yearStart);
  const costs = ((costData ?? []) as (ReportCost & { year_start?: number })[]).filter((c) => c.year_start === undefined || Number(c.year_start) === yearStart);
  // Attendance from Pulse: the school's version follows published months; the preview takes every week.
  const { data: attendance } = yearStart === undefined ? { data: null }
    : await supabase.rpc(preview ? 'governors_attendance_preview' : 'governors_attendance', { p_site: site.id, p_year: yearStart });
  const here = `${base}/${site.id}/report`;
  const statementHref = (id: string) => id.startsWith('preview:') ? `${base}/${site.id}/school-view/${id.slice(8)}` : `${base}/statements/${id}`;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={`${base}/${site.id}`}>{site.name as string}</BackLink>
      <PageHeading eyebrow="Profit share" title="Report for governors" description="Charts for the school to share with its governors, to go with the statements.">
        {rows.length > 0 && <PrintButton label="Print or save as PDF" />}
      </PageHeading>
      {years.length > 1 && (
        <nav className="tabs no-print" aria-label="Choose a year">
          {years.map((y) => (
            <Link key={y} className="tab" href={`${here}?year=${y}${preview ? '&preview=1' : ''}`} aria-current={y === yearStart ? 'page' : undefined}><LinkPending />{yearLabel(y)}</Link>
          ))}
        </nav>
      )}
      <SchoolNav items={await loadHubSchoolNav(supabase, club.id, site.id as string, base)} current="report"
        overviewHref={`${base}/${site.id}/school-view`} reportHref={`${here}${preview ? '?preview=1' : ''}`} />
      {preview ? (
        <p className="callout warn no-print">
          <strong>Preview, not what the school sees yet.</strong> This includes months that are not published. The school’s report only uses published statements.
          {published.length > 0 && <> <Link href={here}>Show the published report</Link></>}
        </p>
      ) : hasDrafts && (
        <p className="callout no-print">This is exactly what the school sees. <Link href={`${here}?preview=1`}>Preview it with the months not yet published</Link></p>
      )}
      {rows.length === 0 ? (
        <p className="callout">There is nothing to show for {site.name as string} yet. Enter a month’s income and costs and the report builds itself.</p>
      ) : (
        <ProfitReport rows={rows} costs={costs} statementHref={statementHref} preview={preview} attendance={attendance as Attendance | null} />
      )}
    </HubShell>
  );
}
