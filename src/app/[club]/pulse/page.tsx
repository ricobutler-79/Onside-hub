import Link from 'next/link';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate, formatPounds } from '@/lib/labels';
import { DAYS, GROUPS, type Group } from '@/lib/pulse/report-parser';
import { addWeeks, isMonday, mondayOf } from '@/lib/pulse/weeks';
import type { Site, WeeklyTotals } from '@/lib/types';

export const metadata = { title: 'Pulse' };

/** One row of the weekly_report_sessions view: a report's bookings by day for one session. */
type SessionDays = { site_id: string; session: Group; mon: number; tue: number; wed: number; thu: number; fri: number; gross_pence: number };
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;
const SESSION_LABEL: Record<Group, string> = { Breakfast: 'Breakfast', 'After school': 'After school', 'Late club': 'Late club' };

const occupancy = (t: Pick<WeeklyTotals, 'capacity' | 'booked_with_capacity'>) =>
  t.capacity ? Math.round((t.booked_with_capacity / t.capacity) * 100) : null;

/**
 * Pulse overview: every setting's bookings for each day of the week, for all activities or one
 * session, with a daily total. Each setting opens its own page. The figures come from the
 * database (weekly_report_totals, weekly_report_sessions); this page only lays them out.
 */
export default async function PulsePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);

  // Default to the latest week that has any report.
  const requested = param(query.week);
  let week = isMonday(requested) ? requested : undefined;
  if (!week) {
    const { data } = await supabase.from('weekly_reports').select('week_start').eq('org_id', club.id)
      .order('week_start', { ascending: false }).limit(1).maybeSingle();
    week = (data?.week_start as string | undefined) ?? mondayOf(new Date());
  }
  const before = addWeeks(week, -1);

  const [totalsResult, sitesResult, sessionsResult] = await Promise.all([
    supabase.from('weekly_report_totals').select('*').eq('org_id', club.id).gte('week_start', before).lte('week_start', week),
    supabase.from('sites').select('id, name, kind').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('weekly_report_sessions').select('site_id, session, mon, tue, wed, thu, fri, gross_pence')
      .eq('org_id', club.id).eq('week_start', week),
  ]);
  const all = (totalsResult.data ?? []) as WeeklyTotals[];
  const thisWeek = all.filter((t) => t.week_start === week);
  const lastWeek = all.filter((t) => t.week_start === before);
  const sessionRows = (sessionsResult.data ?? []) as SessionDays[];
  const reported = new Set(thisWeek.map((t) => t.site_id));
  // Pulse is about the wraparound settings; a school we only coach at appears if it has a report.
  const sites = ((sitesResult.data ?? []) as Pick<Site, 'id' | 'name' | 'kind'>[])
    .filter((s) => s.kind === 'wraparound' || reported.has(s.id));
  const sum = (rows: WeeklyTotals[], key: 'bookings' | 'capacity' | 'booked_with_capacity' | 'gross_pence') =>
    rows.reduce((n, r) => n + Number(r[key]), 0);
  const weekTotals = { capacity: sum(thisWeek, 'capacity'), booked_with_capacity: sum(thisWeek, 'booked_with_capacity') };
  const base = `/${club.slug}/pulse`;

  const change = (now: number, was: number, text: (n: number) => string) =>
    lastWeek.length === 0 ? 'No reports the week before' : now === was ? 'Same as the week before'
      : `${text(Math.abs(now - was))} ${now > was ? 'up' : 'down'} on the week before`;
  const toImport = sites.filter((s) => !reported.has(s.id)).length;
  const full = thisWeek.filter((t) => t.capacity_alerts && t.full_sessions > 0).length;
  const FILTERS = [
    { key: '', label: 'All settings', count: sites.length },
    { key: 'import', label: 'To import', count: toImport },
    { key: 'full', label: 'Full sessions', count: full },
  ];
  const show = FILTERS.find((f) => f.key === param(query.show))?.key ?? '';
  const session = GROUPS.find((g) => g === param(query.session));
  const shownSites = sites.filter((s) => {
    const t = thisWeek.find((r) => r.site_id === s.id);
    return show === '' || (show === 'import' ? !t : Boolean(t && t.capacity_alerts && t.full_sessions > 0));
  });
  const href = (changes: Record<string, string | undefined>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ week, show: show || undefined, session, ...changes })) if (value) search.set(key, value);
    return `?${search}`;
  };

  // Each setting's bookings by day, for the session chosen (or all of them).
  const dayFigures = (siteId: string) => {
    const rows = sessionRows.filter((r) => r.site_id === siteId && (!session || r.session === session));
    return { days: DAY_KEYS.map((k) => rows.reduce((n, r) => n + r[k], 0)), gross: rows.reduce((n, r) => n + Number(r.gross_pence), 0) };
  };
  const grid = shownSites.map((s) => ({ site: s, has: reported.has(s.id), totals: thisWeek.find((t) => t.site_id === s.id), ...dayFigures(s.id) }));
  const dailyTotal = DAY_KEYS.map((_, i) => grid.reduce((n, g) => n + (g.days[i] ?? 0), 0));
  const weekBookings = dailyTotal.reduce((a, b) => a + b, 0);
  const weekGross = grid.reduce((n, g) => n + g.gross, 0);
  const now = new Date();
  const londonDay = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Europe/London' }).format(now);
  const todayIndex = week === mondayOf(now) ? DAYS.indexOf(londonDay) : -1;
  const today = (i: number) => (i === todayIndex ? 'is-today' : undefined);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="pulse" root>
      <header className="pn-head">
        <div>
          <span className="pn-eyebrow">Pulse</span>
          <h1>Setting numbers</h1>
          <p>Bookings and sales across your settings, from the booking website’s weekly reports.</p>
        </div>
        <Link className="button primary" href={`${base}/import?week=${week}`}><Upload size={16} aria-hidden="true" /> Import weekly data</Link>
      </header>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <div className="pn-bar">
        <div className="pn-week">
          <Link href={href({ week: addWeeks(week, -1) })} aria-label="Previous week"><ChevronLeft size={18} aria-hidden="true" /></Link>
          <span><CalendarDays size={17} aria-hidden="true" /> w/c {formatDate(week)}</span>
          <Link href={href({ week: addWeeks(week, 1) })} aria-label="Next week"><ChevronRight size={18} aria-hidden="true" /></Link>
        </div>
        <div className="chips" role="group" aria-label="Session">
          <Link className="chip" href={href({ session: undefined })} scroll={false} aria-current={!session ? 'true' : undefined}>All activities</Link>
          {GROUPS.map((g) => (
            <Link key={g} className="chip" href={href({ session: g })} scroll={false} aria-current={session === g ? 'true' : undefined}>{SESSION_LABEL[g]}</Link>
          ))}
        </div>
      </div>

      <div className="stat-row spaced pn-stats">
        <div className="stat"><span>Bookings</span><strong>{sum(thisWeek, 'bookings').toLocaleString('en-GB')}</strong><small>{change(sum(thisWeek, 'bookings'), sum(lastWeek, 'bookings'), (n) => n.toLocaleString('en-GB'))}</small></div>
        <div className="stat"><span>Gross sales</span><strong>{formatPounds(sum(thisWeek, 'gross_pence'))}</strong><small>{change(sum(thisWeek, 'gross_pence'), sum(lastWeek, 'gross_pence'), formatPounds)}</small></div>
        <div className="stat"><span>Occupancy</span><strong>{occupancy(weekTotals) ?? '—'}{occupancy(weekTotals) != null && '%'}</strong><small>Where a capacity is set</small></div>
        <div className="stat"><span>Settings reported</span><strong>{sites.filter((s) => reported.has(s.id)).length} of {sites.length}</strong><small>{toImport > 0 ? <Link href={href({ show: 'import' })}>{toImport} to import</Link> : 'All in'}</small></div>
      </div>

      <section className="pn-card">
        <header>
          <h2>{session ? `${SESSION_LABEL[session]} bookings` : 'Weekly bookings'}</h2>
          <span>{weekBookings.toLocaleString('en-GB')} across {grid.filter((g) => g.has).length} setting{grid.filter((g) => g.has).length === 1 ? '' : 's'}</span>
          <div className="chips pn-card-chips" role="group" aria-label="Filter settings">
            {FILTERS.map((f) => (
              <Link key={f.key} className="chip" href={href({ show: f.key || undefined })} scroll={false} aria-current={show === f.key ? 'true' : undefined}>
                {f.label} · {f.count}
              </Link>
            ))}
          </div>
        </header>
        {sites.length === 0 ? (
          <p className="empty">Add your sites first (Sites, in the menu).</p>
        ) : grid.length === 0 ? <p className="empty">No settings to show.</p> : (
          <div className="table-scroll">
            <table className="pn-grid pn-sites">
              <thead>
                <tr>
                  <th scope="col">Setting</th>
                  {DAYS.map((d, i) => <th key={d} scope="col" className={today(i)}>{d}{i === todayIndex && <small>Today</small>}</th>)}
                  <th scope="col">Week</th>
                  <th scope="col">Gross</th>
                </tr>
              </thead>
              <tbody>
                {grid.map(({ site, has, totals, days, gross }) => (
                  <tr key={site.id}>
                    <th scope="row">
                      <Link className="pn-open" href={`${base}/${site.id}?week=${week}`}>
                        {site.name} <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                      {has
                        ? <small>{totals && occupancy(totals) != null ? `${occupancy(totals)}% full` : 'No capacity set'}{totals?.capacity_alerts && totals.full_sessions > 0 && <> · <Pill tone="warn">{totals.full_sessions} full</Pill></>}</small>
                        : <small>No report · <Link href={`${base}/import?week=${week}&site=${site.id}`}>Import</Link></small>}
                    </th>
                    {days.map((n, i) => (
                      <td key={i} className={today(i)}>{has && n > 0 ? <strong>{n.toLocaleString('en-GB')}</strong> : <span className="pn-none">–</span>}</td>
                    ))}
                    <td>{has ? <strong>{days.reduce((a, b) => a + b, 0).toLocaleString('en-GB')}</strong> : <span className="pn-none">–</span>}</td>
                    <td>{has ? formatPounds(gross) : <span className="pn-none">–</span>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="pn-band">
                  <th scope="row">Daily total</th>
                  {dailyTotal.map((n, i) => <td key={i} className={today(i)}><strong>{n.toLocaleString('en-GB')}</strong></td>)}
                  <td><strong>{weekBookings.toLocaleString('en-GB')}</strong></td>
                  <td>{formatPounds(weekGross)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </HubShell>
  );
}
