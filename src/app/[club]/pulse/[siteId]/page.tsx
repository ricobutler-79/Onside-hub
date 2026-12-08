import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalendarDays, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { PulseSitePicker } from '@/components/pulse-site-picker';
import { BackLink, Flash, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate, formatDateTime, formatPounds } from '@/lib/labels';
import { DAYS, GROUPS, summarise, type Activity, type Cell, type Group } from '@/lib/pulse/report-parser';
import { addWeeks, isMonday, mondayOf } from '@/lib/pulse/weeks';
import type { Site } from '@/lib/types';
import { saveNotes } from '../actions';

export const metadata = { title: 'Pulse site report' };

type Report = { id: string; week_start: string; rows: Activity[]; notes: string; updated_at: string };

const GROUP_TITLE: Record<Group, string> = { Breakfast: 'Breakfast Club', 'After school': 'After school total', 'Late club': 'Late club total' };
const GROUP_CLASS: Record<Group, string> = { Breakfast: 'is-breakfast', 'After school': 'is-after', 'Late club': 'is-late' };

export default async function PulseSitePage({ params, searchParams }: PageProps<{ club: string; siteId: string }>) {
  const { club: slug, siteId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);

  const { data: siteRow } = await supabase.from('sites').select('*').eq('org_id', club.id).eq('id', siteId).maybeSingle();
  const site = siteRow as Site | null;
  if (!site) notFound();

  // The chosen week, or this site's latest report.
  const requested = param(query.week);
  const reportQuery = supabase.from('weekly_reports').select('id, week_start, rows, notes, updated_at').eq('site_id', site.id);
  const { data } = isMonday(requested)
    ? await reportQuery.eq('week_start', requested).maybeSingle()
    : await reportQuery.order('week_start', { ascending: false }).limit(1).maybeSingle();
  const report = data as Report | null;
  const week = report?.week_start ?? (isMonday(requested) ? requested : undefined);
  const base = `/${club.slug}/pulse`;

  const totals = report ? summarise(report.rows) : null;
  const alerts = site.capacity_alerts && totals ? totals.alerts : [];
  const maxDaily = Math.max(1, ...(totals?.daily ?? [0]));
  const occupancy = totals && totals.capacity ? Math.round(totals.occupancy) : null;

  const { data: siteRows } = await supabase.from('sites').select('id, name').eq('org_id', club.id).eq('is_active', true).order('name');
  const allSites = (siteRows ?? []) as { id: string; name: string }[];
  // Today's column is picked out when the week on show is this week.
  const now = new Date();
  const londonDay = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Europe/London' }).format(now);
  const todayIndex = week === mondayOf(now) ? DAYS.indexOf(londonDay) : -1;
  const dayClass = (i: number, extra = '') => [i === todayIndex ? 'is-today' : '', extra].filter(Boolean).join(' ') || undefined;
  /** One number in the grid: booked, with the capacity small beside it when there is one. */
  const figure = (c: Cell) => (c.closed ? <span className="pn-closed">Closed</span>
    : c.booked === 0 && !c.capacity ? <span className="pn-none">–</span>
      : <><strong>{c.booked}</strong>{c.capacity ? <small>/{c.capacity}</small> : null}</>);
  const isFull = (c: Cell) => Boolean(site.capacity_alerts && c.capacity && c.booked >= c.capacity);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="pulse">
      <BackLink href={`${base}${week ? `?week=${week}` : ''}`}>Pulse</BackLink>
      <header className="pn-head">
        <div>
          <span className="pn-eyebrow">Pulse · setting numbers</span>
          <h1>{site.name}</h1>
          <p>{report ? `Updated ${formatDateTime(report.updated_at)}` : 'No report for this week yet.'}</p>
        </div>
        <Link className="button primary" href={`${base}/import?site=${site.id}${week ? `&week=${week}` : ''}`}><Upload size={16} aria-hidden="true" /> Import weekly data</Link>
      </header>
      <div className="pn-bar">
        {week && (
          <div className="pn-week">
            <Link href={`?week=${addWeeks(week, -1)}`} aria-label="Previous week"><ChevronLeft size={18} aria-hidden="true" /></Link>
            <span><CalendarDays size={17} aria-hidden="true" /> w/c {formatDate(week)}</span>
            <Link href={`?week=${addWeeks(week, 1)}`} aria-label="Next week"><ChevronRight size={18} aria-hidden="true" /></Link>
          </div>
        )}
        <PulseSitePicker base={base} week={week} site={site.id} sites={allSites} />
      </div>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {!report || !totals ? (
        <Panel title="Nothing here yet">
          <p className="empty">Import this week’s report from the booking website.</p>
        </Panel>
      ) : (
        <>
          <div className="stat-row spaced">
            <div className="stat"><span>Bookings</span><strong>{totals.bookings.toLocaleString('en-GB')}</strong></div>
            <div className="stat"><span>Gross sales</span><strong>{formatPounds(Math.round(totals.gross * 100))}</strong></div>
            <div className="stat"><span>Occupancy</span><strong>{occupancy ?? '—'}{occupancy != null && '%'}</strong><small>Where a capacity is set</small></div>
            <div className="stat">
              <span>Full sessions</span><strong>{site.capacity_alerts ? alerts.length : '—'}</strong>
              {!site.capacity_alerts && <small>Not tracked{site.alerts_note ? `: ${site.alerts_note}` : ''}</small>}
            </div>
          </div>

          <div className="grid-sidebar">
            <div>
              <section className="pn-card">
                <header><h2>{site.name}</h2><span>{totals.bookings.toLocaleString('en-GB')} bookings this week</span></header>
                <div className="table-scroll">
                  <table className="pn-grid">
                    <thead>
                      <tr>
                        <th scope="col">Club / session</th>
                        {DAYS.map((d, i) => <th key={d} scope="col" className={dayClass(i)}>{d}{i === todayIndex && <small>Today</small>}</th>)}
                        <th scope="col">Week</th>
                        <th scope="col">Gross</th>
                      </tr>
                    </thead>
                    {GROUPS.map((group) => {
                      const rows = report.rows.filter((r) => r.group === group);
                      if (!rows.length) return null;
                      const only = rows.length === 1 ? rows[0] : undefined;
                      const dayTotal = (i: number) => rows.reduce((n, r) => n + (r.days[i]?.booked ?? 0), 0);
                      const weekTotal = DAYS.reduce((n, _, i) => n + dayTotal(i), 0);
                      const gross = rows.reduce((n, r) => n + Math.round((r.gross ?? 0) * 100), 0);
                      return (
                        <tbody key={group}>
                          <tr className={`pn-band ${GROUP_CLASS[group]}`}>
                            <th scope="row">{only ? only.name : GROUP_TITLE[group]}</th>
                            {DAYS.map((d, i) => {
                              const cell = only?.days[i];
                              return (
                                <td key={d} className={dayClass(i, cell && isFull(cell) ? 'is-full' : '')}>
                                  {cell ? figure(cell) : <strong>{dayTotal(i)}</strong>}
                                </td>
                              );
                            })}
                            <td><strong>{weekTotal}</strong></td>
                            <td>{formatPounds(gross)}</td>
                          </tr>
                          {!only && rows.map((r, n) => (
                            <tr key={`${r.name}-${n}`}>
                              <th scope="row">{r.name}</th>
                              {r.days.map((c, i) => <td key={i} className={dayClass(i, isFull(c) ? 'is-full' : '')}>{figure(c)}</td>)}
                              <td><strong>{r.days.reduce((t, c) => t + c.booked, 0)}</strong></td>
                              <td>{formatPounds(Math.round((r.gross ?? 0) * 100))}</td>
                            </tr>
                          ))}
                        </tbody>
                      );
                    })}
                  </table>
                </div>
                {site.capacity_alerts && <p className="pn-note"><span className="pn-full-key" /> Full: every place is booked.</p>}
              </section>
            </div>
            <div>
              <Panel title="Bookings through the week">
                <table className="table">
                  <tbody>
                    {DAYS.map((d, i) => (
                      <tr key={d}>
                        <td>{d}</td>
                        <td>
                          {totals.closed[i] ? <Pill>Closed</Pill> : <><meter className="progress" min={0} max={maxDaily} value={totals.daily[i]} /> {totals.daily[i]}</>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
              <Panel title="Manager notes">
                <form className="form panel-body" action={saveNotes}>
                  <input type="hidden" name="club" value={club.slug} />
                  <input type="hidden" name="site_id" value={site.id} />
                  <input type="hidden" name="report_id" value={report.id} />
                  <input type="hidden" name="week" value={report.week_start} />
                  <textarea name="notes" defaultValue={report.notes} maxLength={4000} aria-label="Manager notes" />
                  <button className="button secondary small" type="submit">Save notes</button>
                </form>
              </Panel>
            </div>
          </div>
        </>
      )}
    </HubShell>
  );
}
