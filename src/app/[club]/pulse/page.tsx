import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate, formatPounds } from '@/lib/labels';
import { addWeeks, isMonday, mondayOf } from '@/lib/pulse/weeks';
import type { WeeklyTotals } from '@/lib/types';

export const metadata = { title: 'Pulse' };

const occupancy = (t: Pick<WeeklyTotals, 'capacity' | 'booked_with_capacity'>) =>
  t.capacity ? Math.round((t.booked_with_capacity / t.capacity) * 100) : null;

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
  const from = addWeeks(week, -7);

  const [totalsResult, sitesResult] = await Promise.all([
    supabase.from('weekly_report_totals').select('*').eq('org_id', club.id).gte('week_start', from).lte('week_start', week),
    supabase.from('sites').select('id, name').eq('org_id', club.id).eq('is_active', true).order('name'),
  ]);
  const all = (totalsResult.data ?? []) as WeeklyTotals[];
  const sites = (sitesResult.data ?? []) as { id: string; name: string }[];
  const thisWeek = all.filter((t) => t.week_start === week);
  const sum = (rows: WeeklyTotals[], key: 'bookings' | 'capacity' | 'booked_with_capacity' | 'gross_pence') =>
    rows.reduce((n, r) => n + Number(r[key]), 0);
  const weekTotals = { capacity: sum(thisWeek, 'capacity'), booked_with_capacity: sum(thisWeek, 'booked_with_capacity') };
  const trend = Array.from({ length: 8 }, (_, i) => addWeeks(from, i)).map((w) => {
    const rows = all.filter((t) => t.week_start === w);
    return { week: w, bookings: sum(rows, 'bookings'), gross: sum(rows, 'gross_pence'), reports: rows.length };
  });
  const base = `/${club.slug}/pulse`;

  // Headline comparisons with the week before, and the filter chosen for the site list.
  const [previous, current] = trend.slice(-2) as [(typeof trend)[number], (typeof trend)[number]];
  const change = (now: number, before: number, text: (n: number) => string) =>
    previous.reports === 0 ? 'No reports the week before' : now === before ? 'Same as the week before'
      : `${text(Math.abs(now - before))} ${now > before ? 'up' : 'down'} on the week before`;
  const reported = new Set(thisWeek.map((t) => t.site_id));
  const toImport = sites.filter((s) => !reported.has(s.id)).length;
  const full = thisWeek.filter((t) => t.capacity_alerts && t.full_sessions > 0).length;
  const FILTERS = [
    { key: '', label: 'All', count: sites.length },
    { key: 'import', label: 'To import', count: toImport },
    { key: 'full', label: 'Full sessions', count: full },
  ];
  const show = FILTERS.find((f) => f.key === param(query.show))?.key ?? '';
  const shownSites = sites.filter((s) => {
    const t = thisWeek.find((r) => r.site_id === s.id);
    return show === '' || (show === 'import' ? !t : Boolean(t && t.capacity_alerts && t.full_sessions > 0));
  });

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="pulse">
      <header className="pn-head">
        <div>
          <span className="pn-eyebrow">Pulse</span>
          <h1>Setting numbers</h1>
          <p>Bookings and sales across your settings, from the booking website’s weekly reports.</p>
        </div>
        <Link className="button primary" href={`${base}/import?week=${week}`}><Upload size={16} aria-hidden="true" /> Import weekly data</Link>
      </header>
      <div className="pn-bar">
        <div className="pn-week">
          <Link href={`?week=${addWeeks(week, -1)}`} aria-label="Previous week"><ChevronLeft size={18} aria-hidden="true" /></Link>
          <span><CalendarDays size={17} aria-hidden="true" /> w/c {formatDate(week)}</span>
          <Link href={`?week=${addWeeks(week, 1)}`} aria-label="Next week"><ChevronRight size={18} aria-hidden="true" /></Link>
        </div>
        <div className="chips" role="group" aria-label="Filter settings">
          {FILTERS.map((f) => (
            <Link key={f.key} className="chip" href={`?week=${week}${f.key ? `&show=${f.key}` : ''}`} aria-current={show === f.key ? 'true' : undefined}>
              {f.label} · {f.count}
            </Link>
          ))}
        </div>
      </div>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="stat-row spaced pn-stats">
        <div className="stat"><span>Bookings</span><strong>{sum(thisWeek, 'bookings').toLocaleString('en-GB')}</strong><small>{change(current.bookings, previous.bookings, (n) => n.toLocaleString('en-GB'))}</small></div>
        <div className="stat"><span>Gross sales</span><strong>{formatPounds(sum(thisWeek, 'gross_pence'))}</strong><small>{change(current.gross, previous.gross, formatPounds)}</small></div>
        <div className="stat"><span>Occupancy</span><strong>{occupancy(weekTotals) ?? '—'}{occupancy(weekTotals) != null && '%'}</strong><small>Where a capacity is set</small></div>
        <div className="stat"><span>Sites reported</span><strong>{thisWeek.length} of {sites.length}</strong><small>{toImport > 0 ? <Link href={`?week=${week}&show=import`}>{toImport} to import</Link> : 'All in'}</small></div>
      </div>

      <section className="pn-card">
        <header><h2>Settings this week</h2><span>{thisWeek.length} of {sites.length} reported</span></header>
        {sites.length === 0 ? (
          <p className="empty">Add your sites first (Sites, in the menu).</p>
        ) : shownSites.length === 0 ? <p className="empty">No settings to show.</p> : (
          <div className="table-scroll">
            <table className="pn-grid pn-sites">
              <thead><tr><th scope="col">Setting</th><th scope="col">Bookings</th><th scope="col">Occupancy</th><th scope="col">Gross</th><th scope="col">Full sessions</th></tr></thead>
              <tbody>
                {shownSites.map((s) => {
                  const t = thisWeek.find((r) => r.site_id === s.id);
                  return (
                    <tr key={s.id}>
                      <th scope="row"><Link href={`${base}/${s.id}?week=${week}`}>{s.name}</Link></th>
                      {t ? (
                        <>
                          <td><strong>{t.bookings.toLocaleString('en-GB')}</strong></td>
                          <td>{occupancy(t) != null ? <span className="pn-occ"><meter className="progress" min={0} max={100} value={occupancy(t)!} /> <strong>{occupancy(t)}%</strong></span> : <span className="pn-none">–</span>}</td>
                          <td><strong>{formatPounds(t.gross_pence)}</strong></td>
                          <td>{!t.capacity_alerts ? <Pill>Not tracked</Pill> : t.full_sessions ? <Pill tone="warn">{t.full_sessions}</Pill> : <span className="pn-none">–</span>}</td>
                        </>
                      ) : (
                        <td colSpan={4}><Link className="button secondary small" href={`${base}/import?week=${week}&site=${s.id}`}>Import report</Link></td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </HubShell>
  );
}
