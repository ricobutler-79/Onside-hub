import { notFound } from 'next/navigation';
import { ApplicantShell } from '@/components/applicant-shell';
import { PrintButton } from '@/components/print-button';
import { ProfitStatement } from '@/components/profit-statement';
import { PageHeading, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { loadSchoolNav } from '@/lib/school-nav';
import { SchoolNav } from '@/components/school-nav';
import { formatMonth } from '@/lib/labels';
import type { StatementSnapshot } from '@/lib/profit-share';

export const metadata = { title: 'Draft statement for review' };

/**
 * A school contact's view of a month that is not published yet. profit_statement_preview() only
 * answers when Onside has turned on draft review for their site; otherwise this is a 404.
 */
export default async function SchoolDraftPage({ params }: PageProps<{ monthId: string }>) {
  const { monthId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(monthId)) notFound();
  const { supabase, email } = await requireApplicant();
  const { data, error } = await supabase.rpc('profit_statement_preview', { p_month: monthId });
  const snapshot = (error ? null : data) as StatementSnapshot | null;
  if (!snapshot) notFound();

  const navItems = await loadSchoolNav(supabase);

  return (
    <ApplicantShell email={email}>
      <SchoolNav items={navItems} current={monthId} />
      <PageHeading tone="neutral" eyebrow="Draft for review" title={`${snapshot.site} · ${formatMonth(snapshot.month)}`}>
        <PrintButton label="Print" />
      </PageHeading>
      <p className="callout warn no-print">
        <strong>This is a draft, shared for you to review.</strong> It is not confirmed and has not been published. The figures may change before the final statement is issued.
      </p>
      <section className="panel">
        <ProfitStatement snapshot={snapshot} clubName={snapshot.club} version={1} publishedAt={new Date().toISOString()} amendmentReason={null} draft />
      </section>
    </ApplicantShell>
  );
}
