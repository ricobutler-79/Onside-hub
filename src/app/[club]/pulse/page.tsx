import Link from 'next/link';
import { ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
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
  const maxBookings = Math.max(1, ...trend.map((t) => t.bookings));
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
      <PageHeading eyebrow="Pulse" title={`Week of ${formatDate(week)}`} description="Bookings and sales across your sites, from the booking website’s weekly reports.">
        <Link className="button secondary" href={`?week=${addWeeks(week, -1)}`} aria-label="Previous week"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`?week=${addWeeks(week, 1)}`} aria-label="Next week"><ChevronRight size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`${base}/import?week=${week}`}><Upload size={16} aria-hidden="true" /> Import</Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="stat-row spaced">
        <div className="stat"><span>Bookings</span><strong>{sum(thisWeek, 'bookings').toLocaleString('en-GB')}</strong><small>{change(current.bookings, previous.bookings, (n) => n.toLocaleString('en-GB'))}</small></div>
        <div className="stat"><span>Gross sales</span><strong>{formatPounds(sum(thisWeek, 'gross_pence'))}</strong><small>{change(current.gross, previous.gross, formatPounds)}</small></div>
        <div className="stat"><span>Occupancy</span><strong>{occupancy(weekTotals) ?? '—'}{occupancy(weekTotals) != null && '%'}</strong><small>Where a capacity is set</small></div>
        <div className="stat"><span>Sites reported</span><strong>{thisWeek.length} of {sites.length}</strong><small>{toImport > 0 ? <Link href={`?week=${week}&show=import`}>{toImport} to import</Link> : 'All in'}</small></div>
      </div>

      <div className="grid-sidebar">
        <Panel title="Sites this week">
          {sites.length === 0 ? (
            <p className="empty">Add your sites first (Sites, in the menu).</p>
          ) : (
            <>
              <div className="filter-bar">
                <div className="chips" role="group" aria-label="Filter sites">
                  {FILTERS.map((f) => (
                    <Link key={f.key} className="chip" href={`?week=${week}${f.key ? `&show=${f.key}` : ''}`} aria-current={show === f.key ? 'true' : undefined}>
                      {f.label} · {f.count}
                    </Link>
                  ))}
                </div>
              </div>
              {shownSites.length === 0 ? <p className="empty">No sites to show.</p> : (
                <div className="table-scroll">
                  <table className="table">
                    <thead><tr><th>Site</th><th>Bookings</th><th>Occupancy</th><th>Gross</th><th>Full sessions</th></tr></thead>
                    <tbody>
                      {shownSites.map((s) => {
                        const t = thisWeek.find((r) => r.site_id === s.id);
                        return (
                          <tr key={s.id}>
                            <td><Link href={`${base}/${s.id}?week=${week}`}>{s.name}</Link></td>
                            {t ? (
                              <>
                                <td>{t.bookings.toLocaleString('en-GB')}</td>
                                <td>{occupancy(t) != null ? <><meter className="progress" min={0} max={100} value={occupancy(t)!} /> {occupancy(t)}%</> : '—'}</td>
                                <td>{formatPounds(t.gross_pence)}</td>
                                <td>{!t.capacity_alerts ? <Pill>Not tracked</Pill> : t.full_sessions ? <Pill tone="warn">{t.full_sessions}</Pill> : '—'}</td>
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
            </>
          )}
        </Panel>

        <Panel title="Last 8 weeks" description="All sites">
          <table className="table">
            <tbody>
              {trend.map((t) => (
                <tr key={t.week}>
                  <td>
                    <Link href={`?week=${t.week}`} aria-current={t.week === week ? 'true' : undefined}>{formatDate(t.week)}{t.week === week && ' · showing'}</Link>
                    <small>{t.reports} report{t.reports === 1 ? '' : 's'} · {formatPounds(t.gross)}</small>
                  </td>
                  <td><meter className="progress" min={0} max={maxBookings} value={t.bookings} /> {t.bookings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </HubShell>
  );
}
