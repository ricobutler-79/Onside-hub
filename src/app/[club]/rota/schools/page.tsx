import { Check, Send } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireOperations } from '@/lib/auth';
import { siteKindLabels } from '@/lib/labels';
import type { Site } from '@/lib/types';
import { saveStaffContact, sendStaffChangeTest } from '../actions';

export const metadata = { title: 'Rota schools' };

type Row = Pick<Site, 'id' | 'name' | 'kind' | 'staff_contact_name' | 'staff_contact_email'>;

// Who at each school is emailed when the member of staff on a session changes. This is a rota setting:
// it is separate from profit share's school contacts, who sign in to see statements.
export default async function RotaSchoolsPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);
  const canSet = HR_ROLES.includes(role);

  const { data } = await supabase.from('sites')
    .select('id, name, kind, staff_contact_name, staff_contact_email')
    .eq('org_id', club.id).eq('is_active', true).order('name');
  const sites = (data ?? []) as Row[];
  const missing = sites.filter((s) => !s.staff_contact_email).length;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="rota">
      <BackLink href={`/${club.slug}/rota`}>Rota</BackLink>
      <PageHeading eyebrow="Rota" title="Schools"
        description="Who at each school is emailed when the member of staff on a session changes. One address per school, used only for the School staff change email." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel title="School staff change emails"
        description={sites.length === 0 ? undefined : missing === 0 ? 'Every school has an address.' : `${missing} of ${sites.length} still need an address.`}>
        {sites.length === 0 && <p className="empty">No sites yet.</p>}
        {sites.map((site) => (
          <section key={site.id} className="contact-site">
            <h3>
              {site.name}
              <small>{siteKindLabels[site.kind]}{site.staff_contact_email ? '' : ' · no address yet'}</small>
            </h3>
            {canSet ? (
              <form className="setup-add cols-contact" action={saveStaffContact}>
                <input type="hidden" name="club" value={club.slug} />
                <input type="hidden" name="site_id" value={site.id} />
                <input name="staff_contact_name" defaultValue={site.staff_contact_name ?? ''} maxLength={120}
                  placeholder="Name, e.g. School office" aria-label={`Contact name for ${site.name}`} />
                <input name="staff_contact_email" type="email" defaultValue={site.staff_contact_email ?? ''} maxLength={254}
                  placeholder="Email" aria-label={`Email for ${site.name}`} />
                <button className="setup-go" type="submit" aria-label={`Save for ${site.name}`}><Check size={20} aria-hidden="true" /></button>
              </form>
            ) : (
              <p className="muted small contact-none">
                {site.staff_contact_email ? `${site.staff_contact_name ? `${site.staff_contact_name} · ` : ''}${site.staff_contact_email}` : 'HR or the owner can add one.'}
              </p>
            )}
          </section>
        ))}
        {canSet && (
          <form className="button-row panel-body" action={sendStaffChangeTest}>
            <input type="hidden" name="club" value={club.slug} />
            <button className="button secondary small" type="submit"><Send size={14} aria-hidden="true" /> Send me a test</button>
            <span className="muted small">Emails you the school email with made-up details, so you can see what schools get.</span>
          </form>
        )}
      </Panel>
    </HubShell>
  );
}
