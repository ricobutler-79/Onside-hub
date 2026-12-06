import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatMonth } from '@/lib/labels';
import type { Franchise, FranchiseRate, FranchiseSetting, SettingRate } from '@/lib/types';
import { addRate, addSettingRate, saveFranchise, saveSetting } from '../actions';

export const metadata = { title: 'Franchises and settings' };

function SettingFields({ franchises, setting, franchiseId }: {
  franchises: Franchise[];
  setting?: FranchiseSetting;
  /** Adding under a franchise: fixed, so there's nothing to choose. */
  franchiseId?: string;
}) {
  return (
    <>
      <div className="form-row">
        <Field label="Setting name"><input name="name" defaultValue={setting?.name} minLength={2} maxLength={100} required /></Field>
        {franchiseId ? (
          <input type="hidden" name="franchise_id" value={franchiseId} />
        ) : (
          <Field label="Franchise">
            <select name="franchise_id" defaultValue={setting?.franchise_id ?? ''} required>
              <option value="" disabled>Choose…</option>
              {franchises.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </Field>
        )}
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

  const [franchisesResult, ratesResult, settingsResult, settingRatesResult] = await Promise.all([
    supabase.from('franchises').select('id, name, is_active, contact_email').eq('org_id', club.id).order('name'),
    supabase.from('franchise_rates').select('id, franchise_id, from_month, rate_percent').eq('org_id', club.id).order('from_month', { ascending: false }),
    supabase.from('franchise_settings').select('*').eq('org_id', club.id).order('name'),
    supabase.from('setting_rates').select('id, setting_id, from_month, rate_percent').eq('org_id', club.id).order('from_month', { ascending: false }),
  ]);
  const franchises = (franchisesResult.data ?? []) as Franchise[];
  const rates = (ratesResult.data ?? []) as FranchiseRate[];
  const settings = (settingsResult.data ?? []) as FranchiseSetting[];
  const settingRates = (settingRatesResult.data ?? []) as SettingRate[];
  const hidden = <input type="hidden" name="club" value={club.slug} />;
  const thisMonth = new Date().toISOString().slice(0, 7);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <BackLink href={`/${club.slug}/franchise`}>Franchises</BackLink>
      <PageHeading tone="neutral" eyebrow="Finance" title="Franchises and settings" />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {franchises.length === 0 && <p className="empty">No franchises yet. Add one below.</p>}

      <div className="fr-list">
        {franchises.map((f) => {
          const history = rates.filter((r) => r.franchise_id === f.id);
          const rate = history[0];
          const own = settings.filter((s) => s.franchise_id === f.id);
          return (
            <section className={`fr-card${f.is_active ? '' : ' is-off'}`} key={f.id} aria-label={f.name}>
              <header className="fr-head">
                <div className="fr-title">
                  <h2>{f.name}</h2>
                  {rate ? <Pill tone="info">{rate.rate_percent}% MSF</Pill> : <Pill tone="bad">No MSF rate</Pill>}
                  {!f.is_active && <Pill>Off</Pill>}
                </div>
                <details className="fr-manage">
                  <summary>Manage</summary>
                  <div className="fr-manage-body">
                    <form className="form" action={addRate}>
                      {hidden}
                      <input type="hidden" name="franchise_id" value={f.id} />
                      <div className="form-row">
                        <Field label="New MSF rate (%)"><input name="rate_percent" type="number" step="0.01" min={0} max={100} required /></Field>
                        <Field label="From month"><input name="from_month" type="month" defaultValue={thisMonth} required /></Field>
                      </div>
                      <button className="button accent small" type="submit">Save rate</button>
                    </form>
                    <form className="form" action={saveFranchise}>
                      {hidden}
                      <input type="hidden" name="franchise_id" value={f.id} />
                      <div className="form-row">
                        <Field label="Name"><input name="name" defaultValue={f.name} minLength={2} maxLength={100} required /></Field>
                        <Field label="Statements go to">
                          <input name="contact_email" type="email" defaultValue={f.contact_email ?? ''} maxLength={254} />
                        </Field>
                      </div>
                      <label className="checkbox"><input type="checkbox" name="active" defaultChecked={f.is_active} /><span>Active</span></label>
                      <button className="button secondary small" type="submit">Save details</button>
                    </form>
                  </div>
                </details>
              </header>
              <p className="fr-meta">
                {rate ? `${rate.rate_percent}% since ${formatMonth(rate.from_month)}` : 'Set a rate in Manage'}
                {history.length > 1 && ` · before: ${history.slice(1).map((r) => `${r.rate_percent}% from ${formatMonth(r.from_month)}`).join(', ')}`}
                {' · '}{f.contact_email ?? 'no statement email'}
              </p>

              <ul className="fr-settings">
                {own.map((s) => {
                  const ownRates = settingRates.filter((r) => r.setting_id === s.id);
                  const current = ownRates.find((r) => r.from_month.slice(0, 7) <= thisMonth);
                  const hasOwnRate = !s.msf_exempt && current?.rate_percent != null;
                  return (
                    <li key={s.id} className={s.is_active ? undefined : 'is-off'}>
                      <div className="fr-setting">
                        <span className="fr-setting-name">{s.name}</span>
                        <span className="fr-setting-rate">
                          {s.msf_exempt ? <Pill>No fee</Pill>
                            : hasOwnRate ? <Pill tone="info">{current?.rate_percent}% own rate</Pill>
                              : <span className="muted">{rate ? `${rate.rate_percent}%` : '—'}</span>}
                          {!s.is_active && <Pill>Off</Pill>}
                        </span>
                        {(s.starts_on || s.ends_on) && (
                          <small className="fr-setting-dates">
                            {s.starts_on ? `from ${formatDate(s.starts_on)}` : ''}{s.starts_on && s.ends_on ? ' ' : ''}{s.ends_on ? `until ${formatDate(s.ends_on)}` : ''}
                          </small>
                        )}
                        <details className="fr-manage">
                          <summary>Manage</summary>
                          <div className="fr-manage-body">
                            {ownRates.length > 0 && (
                              <p className="small muted">
                                Rate history: {ownRates.map((r) => `${r.rate_percent == null ? 'franchise rate' : `${r.rate_percent}%`} from ${formatMonth(r.from_month)}`).join(' · ')}
                              </p>
                            )}
                            <form className="form" action={addSettingRate}>
                              {hidden}
                              <input type="hidden" name="setting_id" value={s.id} />
                              <div className="form-row">
                                <Field label="Own MSF rate (%)" hint="Blank = use the franchise rate">
                                  <input name="rate_percent" type="number" step="0.01" min={0} max={100} />
                                </Field>
                                <Field label="From month"><input name="from_month" type="month" defaultValue={thisMonth} required /></Field>
                              </div>
                              <button className="button accent small" type="submit">Save rate</button>
                            </form>
                            <form className="form" action={saveSetting}>
                              {hidden}
                              <input type="hidden" name="setting_id" value={s.id} />
                              <SettingFields franchises={franchises} setting={s} />
                              <label className="checkbox"><input type="checkbox" name="active" defaultChecked={s.is_active} /><span>Active</span></label>
                              <button className="button secondary small" type="submit">Save setting</button>
                            </form>
                          </div>
                        </details>
                      </div>
                    </li>
                  );
                })}
                {own.length === 0 && <li className="fr-empty">No settings yet.</li>}
              </ul>

              {f.is_active && (
                <details className="fr-add">
                  <summary>+ Add a setting to {f.name}</summary>
                  <form className="form fr-manage-body" action={saveSetting}>
                    {hidden}
                    <SettingFields franchises={franchises} franchiseId={f.id} />
                    <button className="button accent small" type="submit">Add setting</button>
                  </form>
                </details>
              )}
            </section>
          );
        })}
      </div>

      <details className="fr-add fr-add-franchise" open={franchises.length === 0}>
        <summary>+ New franchise</summary>
        <form className="form fr-manage-body" action={saveFranchise}>
          {hidden}
          <div className="form-row">
            <Field label="Franchise name"><input name="name" minLength={2} maxLength={100} placeholder="e.g. East Warwickshire" required /></Field>
            <Field label="Statements go to (optional)"><input name="contact_email" type="email" maxLength={254} /></Field>
          </div>
          <button className="button accent small" type="submit">Add franchise</button>
        </form>
      </details>
      <p className="small muted fr-note">Fee rates keep their history, so past statements never change when a rate does.</p>
    </HubShell>
  );
}
