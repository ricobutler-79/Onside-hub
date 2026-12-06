import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireMember } from '@/lib/auth';
import { siteKindLabels } from '@/lib/labels';
import type { Site } from '@/lib/types';
import { saveSite } from './actions';

export const metadata = { title: 'Sites' };

function SiteFields({ site }: { site?: Site }) {
  return (
    <>
      <div className="form-row">
        <Field label="Name"><input name="name" defaultValue={site?.name} minLength={2} maxLength={80} required /></Field>
        <Field label="Type">
          <select name="kind" defaultValue={site?.kind ?? 'wraparound'}>
            {Object.entries(siteKindLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </div>
      <label className="checkbox">
        <input type="checkbox" name="capacity_alerts" defaultChecked={site ? site.capacity_alerts : true} />
        <span>Pulse: flag sessions that are full</span>
      </label>
      <Field label="If not, why?" hint="e.g. booking limits are lowered to stop sales, so they aren’t real capacities">
        <input name="alerts_note" defaultValue={site?.alerts_note ?? ''} maxLength={300} />
      </Field>
    </>
  );
}

export default async function SitesPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug);
  const canEdit = finance || operations;

  const { data } = await supabase.from('sites').select('*').eq('org_id', club.id).order('name');
  const sites = (data ?? []) as Site[];
  const hidden = <input type="hidden" name="club" value={club.slug} />;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="sites">
      <PageHeading tone="neutral" eyebrow="Settings" title="Sites"
        description="The places your club runs. Pulse reports, school profit share and the rota are kept per site." />
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <div className="grid-sidebar">
        <Panel title={`${sites.length} sites`}>
          {sites.length === 0 ? (
            <p className="empty">No sites yet.</p>
          ) : (
            <table className="table">
              <tbody>
                {sites.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.name} {!s.is_active && <Pill>Off</Pill>}
                      <small>
                        {siteKindLabels[s.kind]}
                        {!s.capacity_alerts && ` · no full-session alerts${s.alerts_note ? ` (${s.alerts_note})` : ''}`}
                      </small>
                      {canEdit && (
                        <details className="inline-edit">
                          <summary>Edit</summary>
                          <form className="form" action={saveSite}>
                            {hidden}
                            <input type="hidden" name="site_id" value={s.id} />
                            <SiteFields site={s} />
                            <label className="checkbox"><input type="checkbox" name="active" defaultChecked={s.is_active} /><span>Active</span></label>
                            <button className="button accent small" type="submit">Save</button>
                          </form>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        {canEdit && (
          <Panel title="Add a site">
            <form className="form panel-body" action={saveSite}>
              {hidden}
              <SiteFields />
              <button className="button accent small" type="submit">Add site</button>
            </form>
          </Panel>
        )}
      </div>
    </HubShell>
  );
}
