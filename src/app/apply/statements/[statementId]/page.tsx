import { FileDown } from 'lucide-react';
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
import type { ProfitStatementRow } from '@/lib/types';

export const metadata = { title: 'Profit share statement' };

/** A school contact's view. Row level security only returns their site's published, unwithdrawn statements. */
export default async function SchoolStatementPage({ params }: PageProps<{ statementId: string }>) {
  const { statementId } = await params;
  const { supabase, email } = await requireApplicant();
  const { data } = await supabase.from('profit_statements')
    .select('id, month, version, published_at, superseded_at, amendment_reason, snapshot')
    .eq('id', statementId).maybeSingle();
  const statement = data as (Pick<ProfitStatementRow, 'id' | 'month' | 'version' | 'published_at' | 'superseded_at' | 'amendment_reason'>
    & { snapshot: StatementSnapshot }) | null;
  if (!statement) notFound();

  const navItems = await loadSchoolNav(supabase);

  return (
    <ApplicantShell email={email}>
      <SchoolNav items={navItems} current={statement.id} />
      <PageHeading tone="neutral" eyebrow="Profit share statement" title={`${statement.snapshot.site} · ${formatMonth(statement.month)}`}>
        <a className="button accent small" href={`/apply/statements/${statement.id}/download`} download><FileDown size={14} aria-hidden="true" /> Download PDF</a>
        <PrintButton label="Print" />
      </PageHeading>
      {statement.superseded_at && <p className="callout warn">A revised version of this statement has been issued.</p>}
      <section className="panel">
        <ProfitStatement snapshot={statement.snapshot} clubName={statement.snapshot.club}
          version={statement.version} publishedAt={statement.published_at} amendmentReason={statement.amendment_reason} />
      </section>
    </ApplicantShell>
  );
}
