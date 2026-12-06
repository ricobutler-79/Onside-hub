import Link from 'next/link';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { addWeeks, mondayOf } from '@/lib/pulse/weeks';
import { timeText } from '@/lib/rota';
import type { SessionRuns, SessionTemplate, Site } from '@/lib/types';
import { addRegular, addTemplate, generateShifts, removeRegular, setTemplateActive } from '../actions';

export const metadata = { title: 'Rota sessions' };

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const runsLabels: Record<SessionRuns, string> = {
  term_time: 'Term time',
  holidays: 'School holidays',
  every_week: 'Every week',
};

type Person = { id: string; first_name: string; last_name: string };

export default async function SessionsPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);

  const [sitesResult, templatesResult, regularsResult, peopleResult] = await Promise.all([
    supabase.from('sites').select('id, name').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('session_templates').select('*').eq('org_id', club.id).order('weekday').order('starts_at'),
    supabase.from('session_staff').select('template_id, person_id').eq('org_id', club.id),
    supabase.from('people').select('id, first_name, last_name').eq('org_id', club.id).eq('status', 'active').order('first_name'),
  ]);
  const sites = (sitesResult.data ?? []) as Pick<Site, 'id' | 'name'>[];
  const templates = (templatesResult.data ?? []) as SessionTemplate[];
  const regulars = (regularsResult.data ?? []) as { template_id: string; person_id: string }[];
  const people = (peopleResult.data ?? []) as Person[];
  const name = new Map(people.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  const nextMonday = addWeeks(mondayOf(new Date()), 1);
  const hidden = <input type="hidden" name="club" value={club.slug} />;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="rota">
      <BackLink href={`/${club.slug}/rota`}>Rota</BackLink>
      <PageHeading eyebrow="Rota" title="Sessions"
        description="The regular sessions at each site. Make shifts from them for a term at a time; closures and bank holidays are skipped." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {sites.length === 0 && (
        <Panel title="No sites yet">
          <p className="empty">Add your sites first, under <Link href={`/${club.slug}/sites`}>Sites</Link>.</p>
        </Panel>
      )}

      {sites.map((site) => {
        const siteTemplates = templates.filter((t) => t.site_id === site.id);
        return (
          <Panel key={site.id} title={site.name}>
            {siteTemplates.length > 0 && (
              <div className="table-scroll">
                <table className="table">
                  <thead><tr><th>Session</th><th>Staff</th><th>Regulars</th><th /></tr></thead>
                  <tbody>
                    {siteTemplates.map((t) => {
                      const mine = regulars.filter((r) => r.template_id === t.id);
                      const others = people.filter((p) => !mine.some((r) => r.person_id === p.id));
                      return (
                        <tr key={t.id}>
                          <td>
                            <strong>{t.name}</strong>
                            <small>{weekdays[t.weekday - 1]} {timeText(t.starts_at)}–{timeText(t.ends_at)} · {runsLabels[t.runs]}</small>
                            {!t.is_active && <Pill>Switched off</Pill>}
                          </td>
                          <td>{t.staff_needed}</td>
                          <td>
                            {mine.map((r) => (
                              <form key={r.person_id} className="button-row" action={removeRegular}>
                                {hidden}
                                <input type="hidden" name="template_id" value={t.id} />
                                <input type="hidden" name="person_id" value={r.person_id} />
                                <span>{name.get(r.person_id) ?? 'Former staff'}</span>
                                <button className="button secondary small" type="submit" aria-label={`Remove ${name.get(r.person_id)} from ${t.name}`}>Remove</button>
                              </form>
                            ))}
                            {others.length > 0 && mine.length < t.staff_needed && (
                              <form className="button-row" action={addRegular}>
                                {hidden}
                                <input type="hidden" name="template_id" value={t.id} />
                                <label className="visually-hidden" htmlFor={`reg-${t.id}`}>Add a regular</label>
                                <select id={`reg-${t.id}`} name="person_id">
                                  {others.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                                </select>
                                <button className="button secondary small" type="submit">Add</button>
                              </form>
                            )}
                          </td>
                          <td>
                            <form action={setTemplateActive}>
                              {hidden}
                              <input type="hidden" name="template_id" value={t.id} />
                              <input type="hidden" name="active" value={t.is_active ? 'false' : 'true'} />
                              <button className="button secondary small" type="submit">{t.is_active ? 'Switch off' : 'Switch on'}</button>
                            </form>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <details className="panel-body inline-edit">
              <summary>Add a session</summary>
              <form className="form spaced-top" action={addTemplate}>
                {hidden}
                <input type="hidden" name="site_id" value={site.id} />
                <div className="form-row">
                  <Field label="Name"><input name="name" maxLength={80} placeholder="Breakfast Club" required /></Field>
                  <Field label="Day">
                    <select name="weekday" defaultValue="1">{weekdays.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select>
                  </Field>
                </div>
                <div className="form-row three">
                  <Field label="Starts"><input name="starts_at" type="time" required /></Field>
                  <Field label="Ends"><input name="ends_at" type="time" required /></Field>
                  <Field label="Staff needed"><input name="staff_needed" type="number" min={1} max={20} defaultValue={1} required /></Field>
                </div>
                <Field label="Runs">
                  <select name="runs" defaultValue="term_time">
                    {Object.entries(runsLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
                <button className="button secondary small" type="submit">Add session</button>
              </form>
            </details>

            {siteTemplates.some((t) => t.is_active) && (
              <form className="button-row panel-body" action={generateShifts}>
                {hidden}
                <input type="hidden" name="site_id" value={site.id} />
                <label htmlFor={`from-${site.id}`}>Make shifts from</label>
                <input id={`from-${site.id}`} name="from" type="date" defaultValue={nextMonday} required />
                <label htmlFor={`to-${site.id}`}>to</label>
                <input id={`to-${site.id}`} name="to" type="date" defaultValue={addWeeks(nextMonday, 6)} required />
                <button className="button primary small" type="submit">Make shifts</button>
              </form>
            )}
          </Panel>
        );
      })}
    </HubShell>
  );
}
