import { HubShell } from '@/components/hub-shell';
import { BackLink, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import type { Franchise, FranchiseSetting } from '@/lib/types';
import { ImportForm } from './import-form';

export const metadata = { title: 'Import sales' };

export default async function ImportPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const [settingsResult, franchisesResult] = await Promise.all([
    supabase.from('franchise_settings').select('id, name, franchise_id').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('franchises').select('id, name').eq('org_id', club.id),
  ]);
  const franchises = new Map(((franchisesResult.data ?? []) as Pick<Franchise, 'id' | 'name'>[]).map((f) => [f.id, f.name]));
  const settings = ((settingsResult.data ?? []) as Pick<FranchiseSetting, 'id' | 'name' | 'franchise_id'>[]).map((s) => ({
    id: s.id,
    label: `${s.name} (${franchises.get(s.franchise_id) ?? 'no franchise'})`,
  }));
  const month = param(query.month) ?? new Date().toISOString().slice(0, 7);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <BackLink href={`/${club.slug}/franchise?month=${month}`}>Franchises</BackLink>
      <PageHeading tone="neutral" eyebrow="Finance" title="Import a month"
        description="One setting and one month at a time. The management fee is charged on net income: payments in, minus refunds." />
      <Panel title="Paste the monthly transactions">
        {settings.length === 0 ? (
          <p className="empty">Add franchises and settings first.</p>
        ) : (
          <ImportForm club={club.slug} settings={settings} settingId={param(query.setting)} />
        )}
      </Panel>
    </HubShell>
  );
}
