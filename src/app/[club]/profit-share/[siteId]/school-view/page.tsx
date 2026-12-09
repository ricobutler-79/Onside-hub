import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { SchoolStatements, type SchoolStatementRow } from '@/components/school-statements';
import { BackLink, PageHeading, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';

export const metadata = { title: 'View as the school' };

/**
 * The school's landing page as finance sees it: the same component, fed only what the school's
 * own sign-in would return (current published statements that have not been withdrawn).
 */
export default async function SchoolViewPage({ params }: PageProps<{ club: string; siteId: string }>) {
  const { club: slug, siteId } = await params;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const { data: site } = await supabase.from('sites').select('id, name').eq('org_id', club.id).eq('id', siteId).maybeSingle();
  if (!site) notFound();

  const base = `/${club.slug}/profit-share`;
  const [{ data: rows }, { data: yearRows }, { count: contacts }] = await Promise.all([
    supabase.from('profit_statements').select('id, month, version, school_share_pence, published_at, snapshot->>site')
      .eq('org_id', club.id).eq('site_id', site.id).is('superseded_at', null).is('withdrawn_at', null)
      .order('month', { ascending: false }).limit(36),
    supabase.from('profit_share_report').select('year_start, school_share_to_date_pence')
      .eq('org_id', club.id).eq('site_id', site.id).order('month', { ascending: false }).limit(1),
    supabase.from('school_contacts').select('id', { count: 'exact', head: true }).eq('org_id', club.id).eq('site_id', site.id),
  ]);
  const { data: agreement } = await supabase.from('profit_agreements').select('share_drafts').eq('org_id', club.id).eq('site_id', site.id).maybeSingle();
  const shared = Boolean((agreement as { share_drafts: boolean } | null)?.share_drafts);
  // Months still being worked on, for the preview below. Shares come from profit_month_totals.
  const { data: draftRows } = await supabase.from('profit_month_totals')
    .select('id, month, status, school_share_pence, income_lines, cost_lines')
    .eq('org_id', club.id).eq('site_id', site.id).neq('status', 'published').order('month', { ascending: false });
  const drafts: SchoolStatementRow[] = ((draftRows ?? []) as { id: string; month: string; school_share_pence: number; income_lines: number; cost_lines: number }[])
    .filter((m) => m.income_lines > 0)
    .map((m) => ({ id: m.month.slice(0, 7), month: m.month, version: 1, school_share_pence: m.school_share_pence, published_at: '', site: site.name as string }));
  const statements = (rows ?? []) as SchoolStatementRow[];
  const yearSoFar = ((yearRows ?? []) as { year_start: number; school_share_to_date_pence: number }[])[0];

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={`${base}/${site.id}`}>{site.name as string}</BackLink>
      <PageHeading eyebrow="Profit share" title="View as the school"
        description={`What ${site.name as string}’s contacts see when they sign in. Withdrawn statements never appear.`} />
      <p className="callout">
        {contacts ? `${contacts} school ${contacts === 1 ? 'contact has' : 'contacts have'} access.` : 'No school contact has been added yet, so nobody at the school can sign in.'}
        {' '}Links here open the hub’s copy of each statement.
      </p>
      {statements.length === 0 ? (
        <p className="callout warn">Nothing is published for {site.name as string} yet, so the school would see {shared && drafts.length > 0 ? 'only the drafts below' : 'an empty page'} today.</p>
      ) : (
        <SchoolStatements statements={statements} yearSoFar={yearSoFar}
          statementHref={(id) => `${base}/statements/${id}`} pdfHref={(id) => `${base}/statements/${id}/download`} reportHref={`${base}/${site.id}/report`} />
      )}
      {drafts.length > 0 && (
        <>
          <h2 className="preview-rule">
            {shared ? 'Drafts for review' : 'Preview: not published yet'}
            <small>{shared
              ? 'The school can see these too, marked as drafts that are not confirmed. Turn this off in the agreement.'
              : 'Only you can see this. To let the school review drafts, tick the box in the site’s agreement.'}</small>
          </h2>
          <SchoolStatements draft draftLabel={shared ? 'Draft for review, not confirmed' : 'Not published yet'} statements={drafts}
            statementHref={(month) => `${base}/${site.id}/school-view/${month}`} />
        </>
      )}
    </HubShell>
  );
}
