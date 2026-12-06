import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatMonth } from '@/lib/labels';
import type { Franchise, FranchiseRate, FranchiseSetting } from '@/lib/types';
import { addRate, saveFranchise, saveSetting } from '../actions';

export const metadata = { title: 'Franchises and settings' };

function SettingFields({ franchises, setting }: { franchises: Franchise[]; setting?: FranchiseSetting }) {
  return (
    <>
      <div className="form-row">
        <Field label="Setting name"><input name="name" defaultValue={setting?.name} minLength={2} maxLength={100} required /></Field>
        <Field label="Franchise">
          <select name="franchise_id" defaultValue={setting?.franchise_id ?? ''} required>
            <option value="" disabled>Choose…</option>
            {franchises.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="form-row">
        <Field label="Counts from (optional)" hint="e.g. the handover date"><input name="starts_on" type="date" defaultValue={setting?.starts_on ?? ''} /></Field>
        <Field label="Counts until (optional)"><input name="ends_on" type="date" defaultValue={setting?.ends_on ?? ''} /></Field>
      </div>
      <label className="checkbox">
        <input type="checkbox" name="msf_exempt" defaultChecked={setting?.msf_exempt} />
        <span>No management fee for this setting</span>
      </label>
      <Field label="Reason (if no fee)"><input name="exempt_reason" defaultValue={setting?.exempt_reason ?? ''} maxLength={300} /></Field>
    </>
  );
}

export default async function DirectoryPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const [franchisesResult, ratesResult, settingsResult] = await Promise.all([
    supabase.from('franchises').select('id, name, is_active').eq('org_id', club.id).order('name'),
    supabase.from('franchise_rates').select('id, franchise_id, from_month, rate_percent').eq('org_id', club.id).order('from_month', { ascending: false }),
    supabase.from('franchise_settings').select('*').eq('org_id', club.id).order('name'),
  ]);
  const franchises = (franchisesResult.data ?? []) as Franchise[];
  const rates = (ratesResult.data ?? []) as FranchiseRate[];
  const settings = (settingsResult.data ?? []) as FranchiseSetting[];
  const hidden = <input type="hidden" name="club" value={club.slug} />;
  const thisMonth = new Date().toISOString().slice(0, 7);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <BackLink href={`/${club.slug}/franchise`}>Franchises</BackLink>
      <PageHeading tone="neutral" eyebrow="Finance" title="Franchises and settings"
        description="Fee rates keep their history, so past statements never change when a rate does." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="grid-sidebar">
        <div>
          <Panel title="Franchises">
            {franchises.length === 0 && <p className="empty">No franchises yet.</p>}
            {franchises.map((f) => {
              const history = rates.filter((r) => r.franchise_id === f.id);
              return (
                <div className="reference" key={f.id}>
                  <div className="button-row">
                    <strong>{f.name}</strong>
                    {!f.is_active && <Pill>Off</Pill>}
                    {history[0] ? <Pill tone="info">{history[0].rate_percent}% from {formatMonth(history[0].from_month)}</Pill> : <Pill tone="bad">No MSF rate</Pill>}
                  </div>
                  {history.length > 1 && (
                    <span className="small muted">
                      Earlier: {history.slice(1).map((r) => `${r.rate_percent}% from ${formatMonth(r.from_month)}`).join(' · ')}
                    </span>
                  )}
                  <details className="inline-edit">
                    <summary>Change the rate</summary>
                    <form className="form" action={addRate}>
                      {hidden}
                      <input type="hidden" name="franchise_id" value={f.id} />
                      <div className="form-row">
                        <Field label="MSF rate (%)"><input name="rate_percent" type="number" step="0.01" min={0} max={100} required /></Field>
                        <Field label="From month"><input name="from_month" type="month" defaultValue={thisMonth} required /></Field>
                      </div>
                      <button className="button accent small" type="submit">Save rate</button>
                    </form>
                  </details>
                  <details className="inline-edit">
                    <summary>Rename or switch off</summary>
                    <form className="form" action={saveFranchise}>
                      {hidden}
                      <input type="hidden" name="franchise_id" value={f.id} />
                      <Field label="Name"><input name="name" defaultValue={f.name} minLength={2} maxLength={100} required /></Field>
                      <label className="checkbox"><input type="checkbox" name="active" defaultChecked={f.is_active} /><span>Active</span></label>
                      <button className="button secondary small" type="submit">Save</button>
                    </form>
                  </details>
                </div>
              );
            })}
            <form className="form panel-body" action={saveFranchise}>
              {hidden}
              <Field label="New franchise"><input name="name" minLength={2} maxLength={100} placeholder="e.g. East Warwickshire" required /></Field>
              <button className="button secondary small" type="submit">Add franchise</button>
            </form>
          </Panel>
        </div>

        <div>
          <Panel title="Settings" description="The schools and clubs each franchise runs.">
            {settings.length > 0 && (
              <table className="table">
                <tbody>
                  {settings.map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.name} {!s.is_active && <Pill>Off</Pill>} {s.msf_exempt && <Pill>No fee</Pill>}
                        <small>
                          {franchises.find((f) => f.id === s.franchise_id)?.name}
                          {(s.starts_on || s.ends_on) && ` · counts ${s.starts_on ? `from ${formatDate(s.starts_on)}` : ''}${s.ends_on ? ` until ${formatDate(s.ends_on)}` : ''}`}
                        </small>
                        <details className="inline-edit">
                          <summary>Edit</summary>
                          <form className="form" action={saveSetting}>
                            {hidden}
                            <input type="hidden" name="setting_id" value={s.id} />
                            <SettingFields franchises={franchises} setting={s} />
                            <label className="checkbox"><input type="checkbox" name="active" defaultChecked={s.is_active} /><span>Active</span></label>
                            <button className="button accent small" type="submit">Save</button>
                          </form>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {franchises.length > 0 ? (
              <details className="inline-edit panel-body" open={settings.length === 0}>
                <summary>Add a setting</summary>
                <form className="form" action={saveSetting}>
                  {hidden}
                  <SettingFields franchises={franchises.filter((f) => f.is_active)} />
                  <button className="button accent small" type="submit">Add setting</button>
                </form>
              </details>
            ) : (
              <p className="empty">Add a franchise first.</p>
            )}
          </Panel>
        </div>
      </div>
    </HubShell>
  );
}
