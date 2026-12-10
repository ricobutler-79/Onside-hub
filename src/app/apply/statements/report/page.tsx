import Link from 'next/link';
import { LinkPending } from '@/components/link-pending';
import { ApplicantShell } from '@/components/applicant-shell';
import { PrintButton } from '@/components/print-button';
import { ProfitReport, pickReport, type Attendance, type ReportCost, type ReportRow } from '@/components/profit-report';
import { PageHeading, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { loadSchoolNav } from '@/lib/school-nav';
import { SchoolNav } from '@/components/school-nav';
import { yearLabel } from '@/lib/report-charts';

export const metadata = { title: 'Profit share report' };

/** A school contact's charts. Row level security returns only their site's published, current statements. */
export default async function SchoolReportPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  const { data } = await supabase.from('profit_share_report').select('*').order('month');
  const published = (data ?? []) as ReportRow[];
  // Draft review, when Onside has turned it on for the site: the same report with unpublished months.
  const { data: reviewRows } = await supabase.rpc('school_review_months');
  const reviewSites = [...new Set(((reviewRows ?? []) as { site_id: string }[]).map((r) => r.site_id))];
  const wanted = param(query.site) && reviewSites.includes(param(query.site)!) ? param(query.site)! : reviewSites[0];
  const wantsPreview = reviewSites.length > 0 && (param(query.preview) === '1' || published.length === 0);
  const { data: ahead } = wantsPreview && wanted ? await supabase.rpc('profit_share_report_preview', { p_site: wanted }) : { data: null };
  const withDrafts = ((ahead ?? []) as (ReportRow & { is_preview: boolean })[]);
  const preview = wantsPreview && withDrafts.length > 0;
  const monthIds = new Map(((reviewRows ?? []) as { month_id: string; site_id: string; month: string }[]).map((r) => [`${r.site_id}:${r.month}`, r.month_id]));
  const source = preview
    ? withDrafts.map((r) => ({ ...r, statement_id: r.statement_id ?? `draft:${monthIds.get(`${r.site_id}:${r.month}`) ?? ''}` }))
    : published;
  const { sites, siteId, years, yearStart, rows } = pickReport(source, param(query.site), Number(param(query.year)) || undefined);
  const { data: costData } = !siteId || yearStart === undefined ? { data: [] }
    : preview
      ? await supabase.rpc('profit_share_report_costs_preview', { p_site: siteId })
      : await supabase.from('profit_share_report_costs').select('category, cost_pence').eq('site_id', siteId).eq('year_start', yearStart);
  const costs = ((costData ?? []) as (ReportCost & { year_start?: number })[]).filter((c) => c.year_start === undefined || Number(c.year_start) === yearStart);
  const { data: attendance } = siteId && yearStart !== undefined
    ? await supabase.rpc(preview ? 'governors_attendance_preview' : 'governors_attendance', { p_site: siteId, p_year: yearStart })
    : { data: null };
  const link = (site: string, year: number) => `/apply/statements/report?site=${site}&year=${year}${preview ? '&preview=1' : ''}`;
  const statementHref = (id: string) => (id.startsWith('draft:') ? `/apply/statements/draft/${id.slice(6)}` : `/apply/statements/${id}`);

  const navItems = await loadSchoolNav(supabase);

  return (
    <ApplicantShell email={email}>
      <SchoolNav items={navItems} current={'report'} />
      <PageHeading tone="neutral" eyebrow="Profit share" title="Report for governors">
        {rows.length > 0 && <PrintButton label="Print or save as PDF" />}
      </PageHeading>
      {(sites.length > 1 || years.length > 1) && siteId && (
        <nav className="tabs no-print" aria-label="Choose a report">
          {sites.length > 1 && sites.map((s) => (
            <Link key={s.id} className="tab" href={link(s.id, yearStart ?? 0)} aria-current={s.id === siteId ? 'page' : undefined}><LinkPending />{s.name}</Link>
          ))}
          {years.length > 1 && years.map((y) => (
            <Link key={y} className="tab" href={link(siteId, y)} aria-current={y === yearStart ? 'page' : undefined}><LinkPending />{yearLabel(y)}</Link>
          ))}
        </nav>
      )}
      {preview ? (
        <p className="callout warn">
          <strong>This report includes draft months.</strong> They are shared for review, are not confirmed, and may change before they are published.
          {published.length > 0 && <> <Link href="/apply/statements/report">Show published months only</Link></>}
        </p>
      ) : reviewSites.length > 0 && (
        <p className="callout no-print">This report uses published months only. <Link href="/apply/statements/report?preview=1">Include the draft months shared for review</Link></p>
      )}
      {rows.length === 0 ? (
        <p className="callout">There are no published statements yet. The report appears here as soon as the first one is published.</p>
      ) : (
        <ProfitReport rows={rows} costs={costs} statementHref={statementHref} preview={preview} attendance={attendance as Attendance | null} />
      )}
    </ApplicantShell>
  );
}
