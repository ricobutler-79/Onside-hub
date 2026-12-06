import { HubShell } from '@/components/hub-shell';
import { BackLink, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { mondayOf } from '@/lib/pulse/weeks';
import { PulseImportForm } from './import-form';

export const metadata = { title: 'Import a weekly report' };

export default async function PulseImportPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);
  const { data } = await supabase.from('sites').select('id, name').eq('org_id', club.id).eq('is_active', true).order('name');
  const sites = (data ?? []) as { id: string; name: string }[];

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="pulse">
      <BackLink href={`/${club.slug}/pulse`}>Pulse</BackLink>
      <PageHeading eyebrow="Pulse" title="Import a weekly report" description="One site and one week at a time." />
      <Panel title="Paste the report">
        {sites.length === 0 ? (
          <p className="empty">Add your sites first (Sites, in the menu).</p>
        ) : (
          <PulseImportForm club={club.slug} sites={sites} week={param(query.week) ?? mondayOf(new Date())} siteId={param(query.site)} />
        )}
      </Panel>
    </HubShell>
  );
}
