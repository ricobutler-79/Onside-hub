import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatMonth, formatPounds } from '@/lib/labels';
import { statusPill } from '@/lib/profit-share';
import { fridayOf, profitYear, weeksInYear, type WeekPlanRow } from '@/lib/profit-weeks';
import { saveWeek, saveWeeklySales } from '../../actions';

export const metadata = { title: 'Weekly sales' };

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayOnly = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' });
const at = (day: string) => new Date(`${day}T12:00:00Z`);
/** "28–30 Sep", "31 Aug–4 Sep", or "1 Sep" for a single day. */
const shortRange = (from: string, to: string) =>
  from === to ? dayMonth.format(at(from))
    : `${(from.slice(0, 7) === to.slice(0, 7) ? dayOnly : dayMonth).format(at(from))}–${dayMonth.format(at(to))}`;
const poundsInput = (pence: number | null) => (pence == null ? '' : (pence / 100).toFixed(2));

/** Weekly sales for a profit share site: the year's week plan, month by month, with a paste box. */
export default async function WeeklySalesPage({ params, searchParams }: PageProps<{ club: string; siteId: string }>) {
  const { club: slug, siteId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const { data: siteRow } = await supabase.from('sites').select('id, name').eq('org_id', club.id).eq('id', siteId).maybeSingle();
  const site = siteRow as { id: string; name: string } | null;
  if (!site) notFound();

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const wanted = Number(param(query.year));
  const year = Number.isInteger(wanted) && wanted >= 2000 && wanted <= 2100 ? wanted : profitYear(today);

  // The plan, the split of each week between months and every amount come from the database.
  const { data: planRows } = await supabase.rpc('profit_week_plan', { p_site: site.id, p_year: year });
  const plan = (planRows ?? []) as WeekPlanRow[];
  const months = [...new Set(plan.map((r) => r.month))];
  const entered = new Set(plan.filter((r) => r.week_pence != null).map((r) => r.week_start));
  const firstEmpty = plan.find((r) => r.week_pence == null);
  // every week of the year once, by its Monday, for choosing where a paste goes
  const weeks = [...new Map(plan.map((r) => [r.week_start, r])).values()];
  // "7/9 to 11/9/26": the week as finance write it, Monday to Friday
  const slash = (day: string) => `${Number(day.slice(8, 10))}/${Number(day.slice(5, 7))}`;
  const weekDates = (monday: string) => `${slash(monday)} to ${slash(fridayOf(monday))}/${fridayOf(monday).slice(2, 4)}`;
  const total = plan.reduce((n, r) => n + Number(r.part_pence ?? 0), 0);
  const splitWeeks = new Set(plan.filter((r) => r.is_split).map((r) => r.week_start)).size;

  const base = `/${club.slug}/profit-share/${site.id}`;
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="site_id" value={site.id} />
      <input type="hidden" name="year" value={year} />
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={base}>{site.name}</BackLink>
      <PageHeading eyebrow="Profit share" title={`Weekly sales · ${year}/${String(year + 1).slice(2)}`}>
        <Link className="button secondary" href={`?year=${year - 1}`} aria-label="Previous year"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`?year=${year + 1}`} aria-label="Next year"><ChevronRight size={16} aria-hidden="true" /></Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="stat-row spaced">
        <div className="stat"><span>Sales this year</span><strong>{formatPounds(total)}</strong><small>1 Sep {year} to 31 Aug {year + 1}</small></div>
        <div className="stat"><span>Weeks entered</span><strong>{entered.size} of {weeksInYear(year)}</strong></div>
        <div className="stat"><span>Split weeks</span><strong>{splitWeeks}</strong><small>Shared between two months</small></div>
        <div className="stat"><span>Next to enter</span><strong>{firstEmpty ? weekDates(firstEmpty.week_start) : 'All in'}</strong>
          {firstEmpty && <small>Week {firstEmpty.week_no}</small>}</div>
      </div>

      <Panel title="Paste weekly sales"
        description="Paste one week’s report from the booking system (the hub reads the gross total and the days that traded), or a list: the week number then the amount on each line, or just a column of amounts.">
        <form className="form panel-body" action={saveWeeklySales}>
          {hidden}
          <Field label="Sales">
            <textarea name="sales" rows={6} maxLength={8000} required placeholder="Paste the week’s report here" />
          </Field>
          <Field label="Week" hint="Set to the next week without sales. For a column of amounts, this is the first week">
            <select name="week_start" defaultValue={(firstEmpty ?? weeks[0])?.week_start}>
              {weeks.map((w) => (
                <option key={w.week_start} value={w.week_start}>
                  {weekDates(w.week_start)} · week {w.week_no}{w.week_pence != null ? ` · ${formatPounds(w.week_pence)} entered` : ''}
                </option>
              ))}
            </select>
          </Field>
          <button className="button primary" type="submit">Save weekly sales</button>
          <p className="small muted">
            A week that crosses two months is shared by the days it traded in each. A pasted report tells the hub which days
            traded; otherwise it uses the days the club is open (Monday to Friday, less bank holidays and shutdown periods).
            You can set the days or the split yourself on any week below.
          </p>
        </form>
      </Panel>

      <div className="grid-even">
        {months.map((month) => {
          const rows = plan.filter((r) => r.month === month);
          const status = rows[0]?.month_status ?? null;
          const locked = status === 'ready' || status === 'published';
          const monthTotal = rows.reduce((n, r) => n + Number(r.part_pence ?? 0), 0);
          return (
            <Panel key={month} title={formatMonth(month)}
              description={`${formatPounds(monthTotal)} from ${rows.filter((r) => r.part_pence != null).length} of ${rows.length} weeks`}
              actions={status
                ? <Link href={`${base}/${month.slice(0, 7)}`}><Pill tone={statusPill[status].tone}>{statusPill[status].label}</Pill></Link>
                : undefined}>
              <table className="table">
                <thead><tr><th>Week</th><th>Days</th><th>Sales</th></tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const firstPart = r.is_split && r.month.slice(0, 7) === r.week_start.slice(0, 7);
                    return (
                      <tr key={r.week_start}>
                        <td><strong>{r.week_no}</strong></td>
                        <td>
                          {shortRange(r.part_from, r.part_to)}
                          {r.is_split && (
                            <small>
                              Part week · {r.overridden ? 'split set by you' : `${r.weight} of ${r.week_weight} days`}
                              {r.week_pence != null && ` · week total ${formatPounds(r.week_pence)}`}
                            </small>
                          )}
                        </td>
                        <td>
                          {r.part_pence == null ? <span className="muted">—</span> : <strong>{formatPounds(r.part_pence)}</strong>}
                          {!locked && (
                            <details className="inline-edit">
                              <summary>{r.week_pence == null ? 'Enter' : 'Change'}</summary>
                              <form className="form" action={saveWeek}>
                                {hidden}
                                <input type="hidden" name="week_start" value={r.week_start} />
                                <Field label={`Paste the report for ${weekDates(r.week_start)}`} hint="Or enter the figure below">
                                  <textarea name="report" rows={3} maxLength={8000} />
                                </Field>
                                <Field label={r.is_split ? 'Whole week’s sales (£)' : 'Week’s sales (£)'}>
                                  <input name="amount" inputMode="decimal" maxLength={20} defaultValue={poundsInput(r.week_pence)} placeholder="0.00" />
                                </Field>
                                <div className="field">
                                  <span>Days traded</span>
                                  <div className="button-row">
                                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((name, i) => (
                                      <label key={name} className="checkbox">
                                        <input type="checkbox" name="traded_days" value={i + 1} defaultChecked={r.traded_days?.includes(i + 1)} />
                                        <span>{name}</span>
                                      </label>
                                    ))}
                                  </div>
                                  <small>Leave all unticked to use the days the club is open</small>
                                </div>
                                {r.is_split && (
                                  <>
                                    <input type="hidden" name="split" value="yes" />
                                    <Field label="Of which, the earlier month’s part (£)" hint="Leave blank to share it by days open">
                                      <input name="first_part" inputMode="decimal" maxLength={20} placeholder="By days open"
                                        defaultValue={r.overridden && r.week_pence != null && r.part_pence != null
                                          ? poundsInput(firstPart ? Number(r.part_pence) : Number(r.week_pence) - Number(r.part_pence)) : ''} />
                                    </Field>
                                  </>
                                )}
                                <div className="button-row">
                                  <button className="button accent small" type="submit" name="intent" value="save">Save</button>
                                  {r.week_pence != null && (
                                    <button className="button secondary small" type="submit" name="intent" value="clear">Clear week</button>
                                  )}
                                </div>
                              </form>
                            </details>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {locked && <p className="panel-body small muted">Reopen {formatMonth(month)} to change its weeks.</p>}
            </Panel>
          );
        })}
      </div>
    </HubShell>
  );
}
