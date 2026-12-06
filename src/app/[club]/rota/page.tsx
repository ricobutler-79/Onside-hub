import Link from 'next/link';
import { ChevronLeft, ChevronRight, Settings2 } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import { addWeeks, isMonday, mondayOf } from '@/lib/pulse/weeks';
import { timeText } from '@/lib/rota';
import type { Shift, Site } from '@/lib/types';
import { addShift, assignShift, cancelShift } from './actions';

export const metadata = { title: 'Rota' };

type Person = { id: string; first_name: string; last_name: string };
type Cover = { id: string; shift_date: string; starts_at: string; ends_at: string; label: string; site_name: string; reason: 'open' | 'on_leave' };

const TABS = [
  { key: 'week', label: 'Week' },
  { key: 'cover', label: 'Needs cover' },
  { key: 'add', label: 'Add a shift' },
] as const;
type Tab = (typeof TABS)[number]['key'];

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
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${week}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  }).filter((day) => shifts.some((s) => s.shift_date === day));

  const requestedTab = param(query.tab) as Tab | undefined;
  const tab: Tab = TABS.some((t) => t.key === requestedTab) ? requestedTab! : 'week';
  const openThisWeek = shifts.filter((s) => !s.person_id).length;
  const working = new Set(shifts.map((s) => s.person_id).filter(Boolean)).size;

  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="week" value={week} />
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="rota">
      <PageHeading eyebrow="Operations" title={`Rota · w/c ${formatDate(week)}`}>
        <Link className="button secondary" href={`?week=${addWeeks(week, -1)}`} aria-label="Previous week"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`?week=${addWeeks(week, 1)}`} aria-label="Next week"><ChevronRight size={16} aria-hidden="true" /></Link>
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

      {tab === 'week' && days.length === 0 && (
        <Panel title="Nothing on the rota this week">
          <p className="empty">
            Make shifts from your <Link href={`/${club.slug}/rota/sessions`}>sessions</Link>, or <Link href={`?week=${week}&tab=add`}>add a one-off shift</Link>.
          </p>
        </Panel>
      )}

      {tab === 'week' && days.map((day) => (
        <Panel key={day} title={longDay(day)}
          description={`${shifts.filter((s) => s.shift_date === day).length} shifts · ${shifts.filter((s) => s.shift_date === day && !s.person_id).length} open`}>
          <div className="table-scroll">
            <table className="table">
              <tbody>
                {shifts.filter((s) => s.shift_date === day).map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{timeText(s.starts_at)}–{timeText(s.ends_at)}</strong>
                      <small>{s.label} · {siteName.get(s.site_id) ?? 'Site'}</small>
                    </td>
                    <td>
                      {!s.person_id ? <Pill tone="warn">Open</Pill>
                        : onLeave.has(s.id) ? <Pill tone="warn">{personName.get(s.person_id)} · on leave</Pill>
                        : personName.get(s.person_id) ?? 'Former staff'}
                    </td>
                    <td>
                      <form className="button-row" action={assignShift}>
                        {hidden}
                        <input type="hidden" name="shift_id" value={s.id} />
                        <label className="visually-hidden" htmlFor={`who-${s.id}`}>Who’s working</label>
                        <select id={`who-${s.id}`} name="person_id" defaultValue={s.person_id ?? ''}>
                          <option value="">Open (needs cover)</option>
                          {people.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                        </select>
                        <button className="button secondary small" type="submit">Save</button>
                      </form>
                    </td>
                    <td>
                      <form action={cancelShift}>
                        {hidden}
                        <input type="hidden" name="shift_id" value={s.id} />
                        <button className="button secondary small" type="submit" aria-label={`Cancel ${s.label} on ${formatDate(day)}`}>Cancel</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ))}

      {tab === 'add' && sites.length === 0 && (
        <Panel title="Add a one-off shift">
          <p className="empty">Add a <Link href={`/${club.slug}/sites`}>site</Link> first.</p>
        </Panel>
      )}
      {tab === 'add' && sites.length > 0 && (
        <Panel title="Add a one-off shift">
          <form className="form panel-body" action={addShift}>
            {hidden}
            <div className="form-row">
              <Field label="Site">
                <select name="site_id" required>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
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
            <button className="button primary" type="submit">Add shift</button>
          </form>
        </Panel>
      )}
    </HubShell>
  );
}
