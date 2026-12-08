import Link from 'next/link';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, CopyPlus, Plus, Settings2, X } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import { addWeeks, isMonday, mondayOf } from '@/lib/pulse/weeks';
import { timeText } from '@/lib/rota';
import type { Shift, Site } from '@/lib/types';
import { addShift, changeShift } from './actions';

export const metadata = { title: 'Rota' };

type Person = { id: string; first_name: string; last_name: string };
type Cover = { id: string; shift_date: string; starts_at: string; ends_at: string; label: string; site_name: string; reason: 'open' | 'on_leave' };

const TABS = [
  { key: 'week', label: 'Week' },
  { key: 'cover', label: 'Needs cover' },
  { key: 'add', label: 'Add a shift' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const shortDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const longDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export default async function RotaPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);
  const requested = param(query.week);
  const week = isMonday(requested) ? requested : mondayOf(new Date());
  const weekEnd = addWeeks(week, 1);
  const today = new Date().toISOString().slice(0, 10);
  const fortnight = addWeeks(today, 2);

  const [shiftsResult, sitesResult, peopleResult, coverResult] = await Promise.all([
    supabase.from('shifts').select('*').eq('org_id', club.id).eq('status', 'planned')
      .gte('shift_date', week).lt('shift_date', weekEnd).order('shift_date').order('starts_at').order('label'),
    supabase.from('sites').select('id, name').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('people').select('id, first_name, last_name').eq('org_id', club.id).eq('status', 'active')
      .order('first_name').order('last_name'),
    supabase.from('rota_cover').select('id, shift_date, starts_at, ends_at, label, site_name, reason').eq('org_id', club.id)
      .gte('shift_date', today).lt('shift_date', fortnight).order('shift_date').order('starts_at'),
  ]);
  const shifts = (shiftsResult.data ?? []) as Shift[];
  const sites = (sitesResult.data ?? []) as Pick<Site, 'id' | 'name'>[];
  const people = (peopleResult.data ?? []) as Person[];
  const cover = (coverResult.data ?? []) as Cover[];
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  const personName = new Map(people.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  const onLeave = new Set(cover.filter((c) => c.reason === 'on_leave').map((c) => c.id));
  // Monday to Friday always; Saturday and Sunday only when something is on.
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${week}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  }).filter((day, i) => i < 5 || shifts.some((s) => s.shift_date === day));

  // One grid per site: a row for each session (time and name), a column for each day.
  const siteParam = param(query.site);
  const editing = shifts.find((s) => s.id === param(query.edit));
  const shortName = (id: string) => {
    const p = people.find((x) => x.id === id);
    return p ? `${p.first_name} ${p.last_name.slice(0, 1)}.` : 'Former staff';
  };
  const grids = sites
    .map((site) => {
      const own = shifts.filter((s) => s.site_id === site.id);
      const rows = [...new Map(own.map((s) => [`${s.starts_at}|${s.ends_at}|${s.label}`, s])).values()]
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.ends_at.localeCompare(b.ends_at) || a.label.localeCompare(b.label));
      return { site, own, rows, open: own.filter((s) => !s.person_id).length };
    })
    .filter((g) => g.own.length > 0);
  const shownGrids = grids.filter((g) => !siteParam || g.site.id === siteParam);
  const weekHref = (extra: Record<string, string | undefined> = {}) => {
    const q = new URLSearchParams({ week });
    const all = { site: siteParam, ...extra };
    for (const [key, value] of Object.entries(all)) if (value) q.set(key, value);
    return `?${q}`;
  };

  const requestedTab = param(query.tab) as Tab | undefined;
  const tab: Tab = TABS.some((t) => t.key === requestedTab) ? requestedTab! : 'week';
  const openThisWeek = shifts.filter((s) => !s.person_id).length;
  const working = new Set(shifts.map((s) => s.person_id).filter(Boolean)).size;
  const draftCount = shifts.filter((s) => s.is_draft).length;

  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="week" value={week} />
      {siteParam && <input type="hidden" name="site" value={siteParam} />}
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="rota">
      <PageHeading eyebrow="Operations" title={`Rota · w/c ${formatDate(week)}`}>
        <Link className="button secondary" href={`?week=${addWeeks(week, -1)}${siteParam ? `&site=${siteParam}` : ''}`} aria-label="Previous week"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`?week=${mondayOf(new Date())}${siteParam ? `&site=${siteParam}` : ''}`}><CalendarDays size={16} aria-hidden="true" /> This week</Link>
        <Link className="button secondary" href={`?week=${addWeeks(week, 1)}${siteParam ? `&site=${siteParam}` : ''}`} aria-label="Next week"><ChevronRight size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`/${club.slug}/rota/term`}><CopyPlus size={16} aria-hidden="true" /> New term</Link>
        <Link className="button secondary" href={`/${club.slug}/rota/sessions`}><Settings2 size={16} aria-hidden="true" /> Sessions</Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="summary-tiles four">
        <Link className="summary-tile is-ready" href={`?week=${week}`}>
          <span>Shifts this week</span>
          <strong>{shifts.length}</strong>
        </Link>
        <Link className={`summary-tile ${openThisWeek > 0 ? 'is-bad' : 'is-good'}`} href={`?week=${week}`}>
          <span>Open this week</span>
          <strong>{openThisWeek}</strong>
        </Link>
        <div className="summary-tile">
          <span>People working</span>
          <strong>{working}</strong>
        </div>
        <Link className={`summary-tile ${cover.length > 0 ? 'is-warn' : 'is-good'}`} href={`?week=${week}&tab=cover`}>
          <span>Need cover, next two weeks</span>
          <strong>{cover.length}</strong>
        </Link>
      </div>

      {draftCount > 0 && (
        <p className="callout warn spaced">
          <strong>Draft.</strong> {draftCount} shift{draftCount === 1 ? '' : 's'} this week {draftCount === 1 ? 'is' : 'are'} not published yet (dashed outline), so staff can’t see {draftCount === 1 ? 'it' : 'them'}.{' '}
          <Link href={`/${club.slug}/rota/term`}>Check and publish</Link>
        </p>
      )}

      <nav className="tabs" aria-label="Rota sections">
        {TABS.map((t) => (
          <Link key={t.key} className="tab" href={`?week=${week}${t.key === 'week' ? '' : `&tab=${t.key}`}`} aria-current={t.key === tab ? 'page' : undefined}>
            {t.label}
            {t.key === 'cover' && cover.length > 0 && <span className="tab-count is-alert">{cover.length}</span>}
          </Link>
        ))}
      </nav>

      {tab === 'cover' && (
        <Panel title={cover.length ? `${cover.length} shift${cover.length === 1 ? '' : 's'} need cover` : 'Cover'}
          description="The next two weeks: open shifts, and shifts whose person is on approved leave.">
          {cover.length === 0 ? (
            <p className="empty">Everything is covered.</p>
          ) : (
            <table className="table">
              <tbody>
                {cover.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`?week=${mondayOf(new Date(`${c.shift_date}T12:00:00Z`))}`}>{longDay(c.shift_date)}</Link>
                      <small>{timeText(c.starts_at)}–{timeText(c.ends_at)} · {c.label} · {c.site_name}</small>
                    </td>
                    <td><Pill tone="warn">{c.reason === 'open' ? 'Open' : 'On leave'}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {tab === 'week' && grids.length === 0 && (
        <Panel title="Nothing on the rota this week">
          <p className="empty">
            Make shifts from your <Link href={`/${club.slug}/rota/sessions`}>sessions</Link>, or <Link href={`?week=${week}&tab=add`}>add a one-off shift</Link>.
          </p>
        </Panel>
      )}

      {tab === 'week' && grids.length > 0 && (
        <>
          <nav className="rota-sites" aria-label="Sites">
            <Link className="rota-site" href={`?week=${week}`} aria-current={!siteParam ? 'true' : undefined}>All sites</Link>
            {grids.map((g) => (
              <Link key={g.site.id} className={`rota-site${g.open ? ' needs-cover' : ''}`} href={`?week=${week}&site=${g.site.id}`}
                aria-current={siteParam === g.site.id ? 'true' : undefined}>
                {g.site.name}{g.open > 0 && <span>{g.open}</span>}
              </Link>
            ))}
          </nav>
          <p className="rota-key">
            <span className="rota-chip">Name</span> working
            <span className="rota-chip is-open"><AlertTriangle size={12} aria-hidden="true" /> Needs cover</span> nobody on it yet
            <span className="rota-chip is-leave">Name</span> on leave
            <span>Empty = no shift. Tap any name to change it.</span>
          </p>
        </>
      )}

      {tab === 'week' && editing && (
        <section className="rota-edit" id="edit" aria-label="Change this shift">
          <header>
            <div>
              <h2>{siteName.get(editing.site_id) ?? 'Site'} · {longDay(editing.shift_date)}</h2>
              <p>{timeText(editing.starts_at)}–{timeText(editing.ends_at)} · {editing.label} · {editing.person_id ? personName.get(editing.person_id) ?? 'Former staff' : 'Needs cover'}</p>
            </div>
            <Link className="rota-edit-close" href={weekHref()} scroll={false} aria-label="Close"><X size={18} aria-hidden="true" /></Link>
          </header>
          <form action={changeShift}>
            {hidden}
            <input type="hidden" name="shift_id" value={editing.id} />
            <div className="rota-edit-fields">
              <Field label="Who">
                <select name="person_id" defaultValue={editing.person_id ?? ''}>
                  <option value="">Needs cover (nobody yet)</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                </select>
              </Field>
              <Field label="Starts"><input name="starts_at" type="time" defaultValue={timeText(editing.starts_at)} required /></Field>
              <Field label="Ends"><input name="ends_at" type="time" defaultValue={timeText(editing.ends_at)} required /></Field>
              <Field label="Session"><input name="label" maxLength={80} defaultValue={editing.label} required /></Field>
              <div className="rota-edit-wide">
                <Field label="Note (optional)"><input name="note" maxLength={500} defaultValue={editing.note ?? ''} /></Field>
              </div>
            </div>
            <fieldset className="rota-scope">
              <legend>Apply to</legend>
              <label><input type="radio" name="scope" value="one" defaultChecked /> <span><strong>Just this session</strong><small>{longDay(editing.shift_date)} only</small></span></label>
              <label><input type="radio" name="scope" value="future" /> <span><strong>This and all future sessions</strong><small>Every {new Date(`${editing.shift_date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} from this one on, for the same person and time</small></span></label>
            </fieldset>
            <div className="button-row">
              <button className="button accent" type="submit" name="intent" value="save">Save</button>
              <button className="button secondary" type="submit" name="intent" value="remove">Remove from the rota</button>
              <Link className="button secondary" href={weekHref()} scroll={false}>Cancel</Link>
            </div>
            <p className="small muted">A person can’t be on two shifts at the same time: the hub stops the change and says which day clashes. Removed shifts aren’t paid.</p>
          </form>
        </section>
      )}

      {tab === 'week' && shownGrids.map((g) => (
        <section key={g.site.id} className="rota-grid-card">
          <header>
            <h2>{g.site.name}</h2>
            <span>{g.own.length} shifts</span>
            {g.open > 0 && <span className="rota-open-count"><AlertTriangle size={13} aria-hidden="true" /> {g.open} need cover</span>}
            <Link className="button secondary small" href={`?week=${week}&tab=add&site=${g.site.id}`}><Plus size={14} aria-hidden="true" /> Add shift</Link>
          </header>
          <div className="table-scroll">
            <table className="rota-grid">
              <thead>
                <tr>
                  <th scope="col">Session</th>
                  {days.map((day) => <th key={day} scope="col" className={day === today ? 'is-today' : undefined}>{shortDay(day)}</th>)}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((row) => (
                  <tr key={`${row.starts_at}${row.ends_at}${row.label}`}>
                    <th scope="row">
                      <strong>{timeText(row.starts_at)}–{timeText(row.ends_at)}</strong>
                      <small>{row.label}</small>
                    </th>
                    {days.map((day) => (
                      <td key={day} className={day === today ? 'is-today' : undefined}>
                        {g.own.filter((s) => s.shift_date === day && s.starts_at === row.starts_at && s.ends_at === row.ends_at && s.label === row.label).map((s) => (
                          <Link key={s.id} href={`${weekHref({ edit: s.id })}#edit`}
                            className={`rota-chip${!s.person_id ? ' is-open' : onLeave.has(s.id) ? ' is-leave' : ''}${s.is_draft ? ' is-draft' : ''}${s.id === editing?.id ? ' is-editing' : ''}`}
                            title={s.note ?? undefined}>
                            {!s.person_id ? <><AlertTriangle size={12} aria-hidden="true" /> Needs cover</> : shortName(s.person_id)}
                            {s.note && <i aria-hidden="true" />}
                            <span className="visually-hidden">, {longDay(day)}, {s.label}. Change</span>
                          </Link>
                        ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {tab === 'add' && sites.length === 0 && (
        <Panel title="Add a one-off shift">
          <p className="empty">Add a <Link href={`/${club.slug}/sites`}>site</Link> first.</p>
        </Panel>
      )}
      {tab === 'add' && sites.length > 0 && (
        <Panel title="Add a shift" description="A one-off, or the same shift every week up to a date.">
          <form className="form panel-body" action={addShift}>
            {hidden}
            <div className="form-row">
              <Field label="Site">
                <select name="site_id" defaultValue={siteParam ?? undefined} required>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              </Field>
              <Field label="Session"><input name="label" maxLength={80} placeholder="Kids Club" required /></Field>
            </div>
            <div className="form-row three">
              <Field label="Date"><input name="shift_date" type="date" defaultValue={week} required /></Field>
              <Field label="Starts"><input name="starts_at" type="time" required /></Field>
              <Field label="Ends"><input name="ends_at" type="time" required /></Field>
            </div>
            <div className="form-row">
              <Field label="Who">
                <select name="person_id" defaultValue="">
                  <option value="">Open (needs cover)</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                </select>
              </Field>
              <Field label="Unpaid break (minutes)"><input name="break_minutes" type="number" min={0} max={240} defaultValue={0} /></Field>
            </div>
            <Field label="Repeat every week until (optional)" hint="Leave empty for a one-off shift.">
              <input name="repeat_until" type="date" />
            </Field>
            <button className="button primary" type="submit">Add shift</button>
          </form>
        </Panel>
      )}
    </HubShell>
  );
}
