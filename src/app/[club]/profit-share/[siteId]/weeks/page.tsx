import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatMonth, formatPounds } from '@/lib/labels';
import { MONTH, moveMonth, statusPill } from '@/lib/profit-share';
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
  // One month at a time. ?month=2026-09 picks it; otherwise the month of the next week to enter.
  const asked = param(query.month);
  const askedMonth = asked && MONTH.test(asked) && Number(asked.slice(0, 4)) >= 2001 && Number(asked.slice(0, 4)) <= 2099 ? asked : null;
  const year = profitYear(`${askedMonth ?? today.slice(0, 7)}-01`);

  // The plan, the split of each week between months and every amount come from the database.
  const { data: planRows } = await supabase.rpc('profit_week_plan', { p_site: site.id, p_year: year });
  const plan = (planRows ?? []) as WeekPlanRow[];
  const months = [...new Set(plan.map((r) => r.month))];
  const entered = new Set(plan.filter((r) => r.week_pence != null).map((r) => r.week_start));
  const month = askedMonth ?? (plan.find((r) => r.week_pence == null)?.month ?? `${today.slice(0, 7)}-01`).slice(0, 7);
  const monthRows = plan.filter((r) => r.month.slice(0, 7) === month);
  // the paste box starts on this month's next week without sales, or the year's
  const firstEmpty = monthRows.find((r) => r.week_pence == null) ?? plan.find((r) => r.week_pence == null);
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
      <input type="hidden" name="month" value={month} />
    </>
  );

  const next = firstEmpty ?? weeks[0];
  const weekForm = (r: WeekPlanRow, firstPart: boolean) => (
    <form className="form ws-edit" action={saveWeek}>
      {hidden}
      <input type="hidden" name="week_start" value={r.week_start} />
      <Field label={`Paste the report for ${weekDates(r.week_start)}`}>
        <textarea name="report" rows={2} maxLength={8000} placeholder="Paste the week’s report, or enter the figure below" />
      </Field>
      <div className="form-row">
        <Field label={r.is_split ? 'Whole week (£)' : 'Sales (£)'}>
          <input name="amount" inputMode="decimal" maxLength={20} defaultValue={poundsInput(r.week_pence)} placeholder="0.00" />
        </Field>
        {r.is_split && (
          <Field label="Earlier month’s part (£)">
            <input name="first_part" inputMode="decimal" maxLength={20} placeholder="By days"
              defaultValue={r.overridden && r.week_pence != null && r.part_pence != null
                ? poundsInput(firstPart ? Number(r.part_pence) : Number(r.week_pence) - Number(r.part_pence)) : ''} />
          </Field>
        )}
      </div>
      {r.is_split && <input type="hidden" name="split" value="yes" />}
      <div className="ws-days" role="group" aria-label="Days traded">
        <span>Traded</span>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((name, i) => (
          <label key={name}>
            <input type="checkbox" name="traded_days" value={i + 1} defaultChecked={r.traded_days?.includes(i + 1)} />
            <span>{name}</span>
          </label>
        ))}
      </div>
      <div className="button-row">
        <button className="button accent small" type="submit" name="intent" value="save">Save</button>
        {r.week_pence != null && <button className="button secondary small" type="submit" name="intent" value="clear">Clear</button>}
      </div>
    </form>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={base}>{site.name}</BackLink>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <PageHeading eyebrow={`Profit share · weekly sales ${year}/${String(year + 1).slice(2)}`} title={formatMonth(month)}>
        <Link className="button secondary" href={`?month=${moveMonth(month, -1)}`} aria-label={`Previous month, ${formatMonth(moveMonth(month, -1))}`}><ChevronLeft size={16} aria-hidden="true" /></Link>
        <form className="ws-jump">
          <label className="visually-hidden" htmlFor="ws-month">Month</label>
          <input id="ws-month" name="month" type="month" defaultValue={month} key={month} required />
          <button className="button secondary" type="submit">Go</button>
        </form>
        <Link className="button secondary" href={`?month=${moveMonth(month, 1)}`} aria-label={`Next month, ${formatMonth(moveMonth(month, 1))}`}><ChevronRight size={16} aria-hidden="true" /></Link>
      </PageHeading>

      <div className="ws">
        <nav className="ws-strip" aria-label="Months this year">
          {months.map((m) => {
            const rows = plan.filter((r) => r.month === m);
            const done = rows.filter((r) => r.part_pence != null).length;
            return (
              <Link key={m} href={`?month=${m.slice(0, 7)}`} aria-current={m.slice(0, 7) === month ? 'page' : undefined}
                className={done === rows.length ? 'is-complete' : done > 0 ? 'is-started' : undefined}>
                <span>{formatMonth(m).slice(0, 3)}</span>
                <small>{done}/{rows.length}</small>
              </Link>
            );
          })}
          <span className="ws-strip-total">Year so far <strong>{formatPounds(total)}</strong> · {entered.size} of {weeksInYear(year)} weeks</span>
        </nav>

        {next && (
          <form className="ws-next" action={saveWeeklySales}>
            {hidden}
            <div className="ws-next-head">
              <span>{firstEmpty ? 'Next week to enter' : 'Every week is in'}</span>
              <label className="visually-hidden" htmlFor="ws-week">Week</label>
              <select id="ws-week" key={next.week_start} name="week_start" defaultValue={next.week_start} autoComplete="off">
                {weeks.map((w) => (
                  <option key={w.week_start} value={w.week_start}>
                    {weekDates(w.week_start)} · week {w.week_no}{w.week_pence != null ? ` · ${formatPounds(w.week_pence)}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <label className="visually-hidden" htmlFor="ws-sales">Sales</label>
            <textarea id="ws-sales" name="sales" rows={3} maxLength={8000} required
              placeholder="Paste the week’s report from the booking system here" />
            <div className="ws-next-foot">
              <button className="button primary" type="submit">Save week</button>
              <details>
                <summary>How it works</summary>
                <p>
                  The hub reads the gross total and the days that traded. A week that crosses two months is shared by the days it
                  traded in each. You can also paste a list (week number then amount on each line) or a column of amounts starting
                  at the week chosen. Without a report, the hub uses the days the club is open (Monday to Friday, less bank
                  holidays and shutdown periods).
                </p>
              </details>
            </div>
          </form>
        )}

        {(() => {
          const rows = monthRows;
          const status = rows[0]?.month_status ?? null;
          const locked = status === 'ready' || status === 'published';
          const monthTotal = rows.reduce((n, r) => n + Number(r.part_pence ?? 0), 0);
          const done = rows.filter((r) => r.part_pence != null).length;
          return (
            <section className={`ws-month${done === rows.length && rows.length > 0 ? ' is-complete' : ''}`}>
              <header>
                <h2>{formatMonth(month)}</h2>
                {status && status !== 'draft' && <Pill tone={statusPill[status].tone}>{statusPill[status].label}</Pill>}
                <strong>{formatPounds(monthTotal)}</strong>
                <small>{done} of {rows.length} weeks in{splitWeeks > 0 && rows.some((r) => r.is_split) ? ' · part weeks are shared with the month next door' : ''}</small>
              </header>
              {rows.map((r) => {
                const firstPart = r.is_split && r.month.slice(0, 7) === r.week_start.slice(0, 7);
                const line = (
                  <>
                    <span className="ws-no">{r.week_no}</span>
                    <span className="ws-dates">
                      {shortRange(r.part_from, r.part_to)}
                      {r.is_split && (
                        <small>
                          {r.overridden ? 'Part week · your split' : `Part week · ${r.weight} of ${r.week_weight} days`}
                          {r.week_pence != null && ` · whole week ${formatPounds(r.week_pence)}`}
                        </small>
                      )}
                    </span>
                    <span className="ws-amount">{r.part_pence == null ? '—' : formatPounds(r.part_pence)}</span>
                  </>
                );
                return locked ? (
                  <div key={r.week_start} className="ws-week"><div className="ws-line">{line}</div></div>
                ) : (
                  <details key={r.week_start} className={`ws-week${r.part_pence == null ? ' is-empty' : ''}`}>
                    <summary className="ws-line">{line}<span className="ws-go">{r.week_pence == null ? 'Enter' : 'Edit'}</span></summary>
                    {weekForm(r, firstPart)}
                  </details>
                );
              })}
              {rows.length === 0 && <p className="ws-locked">No weeks in this month.</p>}
              {locked && <p className="ws-locked">Reopen {formatMonth(month)} to change its weeks.</p>}
              {status && (
                <p className="ws-locked"><Link href={`${base}/${month}`}>Open {formatMonth(month)}’s costs and statement</Link></p>
              )}
            </section>
          );
        })()}
      </div>
    </HubShell>
  );
}
