import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate, formatDateTime, formatPounds } from '@/lib/labels';
import { DAYS, GROUPS, cellText, summarise, type Activity } from '@/lib/pulse/report-parser';
import { addWeeks, isMonday } from '@/lib/pulse/weeks';
import type { Site } from '@/lib/types';
import { saveNotes } from '../actions';

export const metadata = { title: 'Pulse site report' };

type Report = { id: string; week_start: string; rows: Activity[]; notes: string; updated_at: string };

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

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="pulse">
      <BackLink href={`${base}${week ? `?week=${week}` : ''}`}>Pulse</BackLink>
      <PageHeading
        eyebrow="Pulse"
        title={`${site.name}${week ? ` · w/c ${formatDate(week)}` : ''}`}
        description={report ? `Updated ${formatDateTime(report.updated_at)}` : 'No report for this week yet.'}
      >
        {week && <Link className="button secondary" href={`?week=${addWeeks(week, -1)}`} aria-label="Previous week"><ChevronLeft size={16} aria-hidden="true" /></Link>}
        {week && <Link className="button secondary" href={`?week=${addWeeks(week, 1)}`} aria-label="Next week"><ChevronRight size={16} aria-hidden="true" /></Link>}
        <Link className="button secondary" href={`${base}/import?site=${site.id}${week ? `&week=${week}` : ''}`}><Upload size={16} aria-hidden="true" /> Import</Link>
      </PageHeading>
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
              <Panel title="Activities">
                <div className="table-scroll">
                  <table className="table">
                    <thead>
                      <tr><th>Activity</th>{DAYS.map((d) => <th key={d}>{d.slice(0, 3)}</th>)}<th>Gross</th></tr>
                    </thead>
                    {GROUPS.map((group) => {
                      const rows = report.rows.filter((r) => r.group === group);
                      if (!rows.length) return null;
                      return (
                        <tbody key={group}>
                          <tr><td colSpan={7}><strong>{group}</strong></td></tr>
                          {rows.map((r, i) => (
                            <tr key={`${r.name}-${i}`}>
                              <td>{r.name}</td>
                              {r.days.map((c, d) => (
                                <td key={d}>
                                  {site.capacity_alerts && c.capacity && c.booked >= c.capacity
                                    ? <Pill tone="warn">{cellText(c)}</Pill>
                                    : <span className={c.closed ? 'muted' : undefined}>{cellText(c)}</span>}
                                </td>
                              ))}
                              <td>{formatPounds(Math.round((r.gross ?? 0) * 100))}</td>
                            </tr>
                          ))}
                        </tbody>
                      );
                    })}
                  </table>
                </div>
              </Panel>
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
