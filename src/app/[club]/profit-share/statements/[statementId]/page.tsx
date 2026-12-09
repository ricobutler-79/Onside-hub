import { FileDown } from 'lucide-react';
import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { PrintButton } from '@/components/print-button';
import { ProfitStatement } from '@/components/profit-statement';
import { BackLink, Field, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { loadHubSchoolNav } from '@/lib/school-nav';
import { SchoolNav } from '@/components/school-nav';
import { formatDateTime, formatMonth } from '@/lib/labels';
import type { StatementSnapshot } from '@/lib/profit-share';
import type { ProfitStatementRow } from '@/lib/types';
import { withdrawStatement } from '../../actions';

export const metadata = { title: 'Profit share statement' };

export default async function HubStatementPage({ params, searchParams }: PageProps<{ club: string; statementId: string }>) {
  const { club: slug, statementId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const { data } = await supabase.from('profit_statements').select('*').eq('org_id', club.id).eq('id', statementId).maybeSingle();
  const statement = data as (ProfitStatementRow & { snapshot: StatementSnapshot }) | null;
  if (!statement) notFound();

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={`/${club.slug}/profit-share/${statement.site_id}/${statement.month.slice(0, 7)}`}>
        {statement.snapshot.site} · {formatMonth(statement.month)}
      </BackLink>
      <PageHeading tone="neutral" eyebrow="Profit share statement" title={`${statement.snapshot.site} · ${formatMonth(statement.month)}`}>
        <a className="button accent small" href={`/${club.slug}/profit-share/statements/${statement.id}/download`} download><FileDown size={14} aria-hidden="true" /> Download PDF</a>
        <PrintButton label="Print" />
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <SchoolNav items={await loadHubSchoolNav(supabase, club.id, statement.site_id, `/${club.slug}/profit-share`)} current={statement.id}
        overviewHref={`/${club.slug}/profit-share/${statement.site_id}/school-view`} reportHref={`/${club.slug}/profit-share/${statement.site_id}/report`} />
      {statement.withdrawn_at && (
        <p className="callout warn">Withdrawn {formatDateTime(statement.withdrawn_at)}: {statement.withdrawn_reason}. The school can’t see it.</p>
      )}
      {statement.superseded_at && !statement.withdrawn_at && (
        <p className="callout">Replaced by a later version on {formatDateTime(statement.superseded_at)}.</p>
      )}

      <section className="panel">
        <ProfitStatement snapshot={statement.snapshot} clubName={club.name} version={statement.version}
          publishedAt={statement.published_at} amendmentReason={statement.amendment_reason} />
      </section>

      {!statement.withdrawn_at && (
        <Panel title="Withdraw this statement" description="Hides it from the school. Use it for a statement sent in error; to correct figures, reopen the month and publish a revised version instead.">
          <form className="form panel-body" action={withdrawStatement}>
            <input type="hidden" name="club" value={club.slug} />
            <input type="hidden" name="statement_id" value={statement.id} />
            <Field label="Reason"><input name="reason" minLength={5} maxLength={1000} required /></Field>
            <button className="button danger small" type="submit">Withdraw</button>
          </form>
        </Panel>
      )}
    </HubShell>
  );
}
