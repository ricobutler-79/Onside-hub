import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { MsfStatement } from '@/components/msf-statement';
import { PrintButton } from '@/components/print-button';
import { BackLink, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import type { Franchise, MsfLine } from '@/lib/types';

export const metadata = { title: 'MSF statement' };

/** A franchise's statement for one month: every setting, ready to print or save as a PDF and email. */
export default async function StatementPage({ params, searchParams }: PageProps<{ club: string; franchiseId: string }>) {
  const { club: slug, franchiseId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const month = param(query.month);
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) notFound();

  const [franchiseResult, linesResult] = await Promise.all([
    supabase.from('franchises').select('id, name').eq('org_id', club.id).eq('id', franchiseId).maybeSingle(),
    supabase.from('msf_lines').select('*').eq('franchise_id', franchiseId).eq('month', `${month}-01`).order('setting_name'),
  ]);
  const franchise = franchiseResult.data as Pick<Franchise, 'id' | 'name'> | null;
  if (!franchise) notFound();
  const lines = (linesResult.data ?? []) as MsfLine[];

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <div className="msf-toolbar no-print">
        <BackLink href={`/${club.slug}/franchise?month=${month}`}>Franchises</BackLink>
        <PrintButton label="Print or save as PDF" />
      </div>
      <MsfStatement clubName={club.name} franchiseName={franchise.name} month={month} lines={lines} />
    </HubShell>
  );
}
