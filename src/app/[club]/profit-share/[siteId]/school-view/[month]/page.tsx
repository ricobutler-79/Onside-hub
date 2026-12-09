import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { ProfitStatement } from '@/components/profit-statement';
import { BackLink, PageHeading, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { loadHubSchoolNav } from '@/lib/school-nav';
import { SchoolNav } from '@/components/school-nav';
import { formatMonth } from '@/lib/labels';
import type { StatementSnapshot } from '@/lib/profit-share';

export const metadata = { title: 'Statement preview' };

/**
 * A month's statement as the school would see it if it were published now. The snapshot comes
 * from profit_statement_preview(), which builds it exactly as publishing does. Finance only.
 */
export default async function StatementPreviewPage({ params }: PageProps<{ club: string; siteId: string; month: string }>) {
  const { club: slug, siteId, month } = await params;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) notFound();
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const { data: row } = await supabase.from('profit_months').select('id, status')
    .eq('org_id', club.id).eq('site_id', siteId).eq('month', `${month}-01`).maybeSingle();
  if (!row) notFound();
  const { data } = await supabase.rpc('profit_statement_preview', { p_month: row.id });
  const snapshot = data as StatementSnapshot | null;
  if (!snapshot) notFound();

  const base = `/${club.slug}/profit-share/${siteId}`;
  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={`${base}/school-view`}>View as the school</BackLink>
      <PageHeading eyebrow="Statement preview" title={`${snapshot.site} · ${formatMonth(month)}`}
        description="How this month’s statement will read once it is published." />
      <SchoolNav items={await loadHubSchoolNav(supabase, club.id, siteId, `/${club.slug}/profit-share`)} current={`draft:${month}`}
        overviewHref={`${base}/school-view`} reportHref={`${base}/report?preview=1`} />
      <p className="callout warn">
        <strong>Draft, not published.</strong> The school sees this only if you have turned on draft review for the site. Figures follow the month as it stands now and will change if you edit it.
      </p>
      <section className="panel">
        <ProfitStatement snapshot={snapshot} clubName={snapshot.club} version={1} publishedAt={new Date().toISOString()} amendmentReason={null} draft />
      </section>
    </HubShell>
  );
}
