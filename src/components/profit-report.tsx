// The profit share report: charts a school can share with its governors, to go with the monthly
// statements. Drawn on the server as plain SVG (no scripts, no inline styles). Every amount is a
// stored figure from a published statement, or a year-to-date total from profit_share_report.
import Link from 'next/link';
import { formatMonth, formatPounds } from '@/lib/labels';
import { axis, monthTick, shares, shortPounds, yearLabel } from '@/lib/report-charts';

export type ReportRow = {
  statement_id: string; site_id: string; site: string; club: string; month: string; year_start: number;
  income_pence: number; cost_pence: number; profit_pence: number; school_share_pence: number; onside_pence: number;
  income_to_date_pence: number; cost_to_date_pence: number; profit_to_date_pence: number;
  school_share_to_date_pence: number; onside_to_date_pence: number;
  school_share_bps?: number | null; school_note?: string | null; is_preview?: boolean;
};
export type ReportCost = { category: string; cost_pence: number };

type Series = { name: string; cls: string; values: number[] };

/** Places booked, from Pulse (governors_attendance). Counts only. */
export type Attendance = {
  week_count: number; bookings: number; places: number; booked_with_places: number;
  weeks: { week_start: string; bookings: number }[];
  clubs: { name: string; bookings: number; places: number }[];
  days: { dow: number; bookings: number }[];
  quietest: { name: string; dow: number; sessions: number; bookings: number; places: number }[];
};
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const whole = (n: number) => new Intl.NumberFormat('en-GB').format(n);
const shortCount = (n: number) => (Math.abs(n) >= 10000 ? `${Number((n / 1000).toFixed(1))}k` : whole(n));
const weekTick = (week: string) => new Date(`${week}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
type Format = { tick: (n: number) => string; value: (n: number) => string };
const MONEY: Format = { tick: shortPounds, value: (n) => formatPounds(n) };
const COUNT: Format = { tick: shortCount, value: whole };

// Drawn close to the size it is shown at in a three-column row, so the labels stay readable.
const W = 420, H = 178, L = 40, R = 10, T = 16, B = 24;
const plotW = W - L - R, plotH = H - T - B;

/** A column with a 4px rounded data end and a square foot on the baseline. */
function column(x: number, w: number, y0: number, y1: number) {
  const r = Math.min(4, w / 2, Math.abs(y1 - y0));
  return y1 <= y0
    ? `M${x},${y0}V${y1 + r}q0,${-r} ${r},${-r}H${x + w - r}q${r},0 ${r},${r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}q0,${r} ${r},${r}H${x + w - r}q${r},0 ${r},${-r}V${y0}Z`;
}

function Frame({ ticks, y, children, label, format = MONEY }: { ticks: number[]; y: (v: number) => number; children: React.ReactNode; label: string; format?: Format }) {
  return (
    <svg className="rc-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {ticks.map((t) => (
        <g key={t}>
          <line className={t === 0 ? 'rc-base' : 'rc-grid'} x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
          <text className="rc-tick" x={L - 6} y={y(t) + 4} textAnchor="end">{format.tick(t)}</text>
        </g>
      ))}
      {children}
    </svg>
  );
}

function Columns({ months, series, label, mark, format = MONEY, names }: {
  months: string[]; series: Series[]; label: string; mark?: boolean; format?: Format;
  /** Axis label and full name for each column, when the columns are not months. */
  names?: { tick: string; full: string }[];
}) {
  const { min, max, ticks } = axis(series.flatMap((s) => s.values));
  const y = (v: number) => T + (plotH * (max - v)) / (max - min);
  const band = plotW / months.length;
  const barW = Math.max(5, Math.min(22, (band - 10) / series.length - 2));
  const groupW = series.length * barW + (series.length - 1) * 2;
  // Single series: name only the highest month and the latest, never every column.
  const only = series.length === 1 ? series[0]!.values : [];
  const top = only.indexOf(Math.max(...only));
  return (
    <Frame ticks={ticks} y={y} label={label} format={format}>
      {months.map((m, i) => {
        const x0 = L + band * i + (band - groupW) / 2;
        return (
          <g key={m}>
            {series.map((s, k) => (
              <path key={s.name} className={s.cls} d={column(x0 + k * (barW + 2), barW, y(0), y(s.values[i]!))}>
                <title>{`${names?.[i]?.full ?? formatMonth(m)}: ${s.name} ${format.value(s.values[i]!)}`}</title>
              </path>
            ))}
            {mark && (i === top || i === months.length - 1) && (
              <text className="rc-val" x={x0 + groupW / 2} y={only[i]! >= 0 ? y(only[i]!) - 6 : y(only[i]!) + 14} textAnchor="middle">
                {format.value(only[i]!)}
              </text>
            )}
            <text className="rc-tick" x={L + band * i + band / 2} y={H - 7} textAnchor="middle">{names?.[i]?.tick ?? monthTick(m)}</text>
          </g>
        );
      })}
    </Frame>
  );
}

function Growth({ months, values, label }: { months: string[]; values: number[]; label: string }) {
  const { min, max, ticks } = axis(values);
  const y = (v: number) => T + (plotH * (max - v)) / (max - min);
  const band = plotW / months.length;
  const x = (i: number) => L + band * i + band / 2;
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  const last = values.length - 1;
  return (
    <Frame ticks={ticks} y={y} label={label}>
      {values.length > 1 && <path className="rc-wash" d={`${line}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} />}
      {values.length > 1 && <path className="rc-line" d={line} />}
      {values.map((v, i) => (
        <g key={months[i]}>
          <circle className="rc-dot" cx={x(i)} cy={y(v)} r={i === last ? 4.5 : 3.5}>
            <title>{`By the end of ${formatMonth(months[i]!)}: ${formatPounds(v)}`}</title>
          </circle>
          <text className="rc-tick" x={x(i)} y={H - 7} textAnchor="middle">{monthTick(months[i]!)}</text>
        </g>
      ))}
      <text className="rc-val" x={Math.min(x(last), W - R - 30)} y={y(values[last]!) - 10} textAnchor="middle">{formatPounds(values[last])}</text>
    </Frame>
  );
}

function Legend({ items }: { items: { name: string; cls: string; note?: string }[] }) {
  return (
    <ul className="rc-legend">
      {items.map((item) => (
        <li key={item.name}><span className={`rc-key ${item.cls}`} aria-hidden="true" />{item.name}{item.note && <small>{item.note}</small>}</li>
      ))}
    </ul>
  );
}

/** One whole (the year's income) split into where it went. Drawn only when the parts are all positive. */
function Split({ parts }: { parts: { name: string; cls: string; pence: number }[] }) {
  const pct = shares(parts.map((p) => p.pence));
  const total = parts.reduce((n, p) => n + p.pence, 0);
  const widths = parts.map((p) => (420 * p.pence) / total);
  const starts = widths.map((_, i) => widths.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <>
      <svg className="rc-split" viewBox="0 0 420 22" role="img"
        aria-label={parts.map((p, i) => `${p.name} ${pct[i]}%`).join(', ')}>
        {parts.map((p, i) => {
          const w = widths[i]!;
          const at = starts[i]!;
          if (w <= 0) return null;
          return (
            <g key={p.name}>
              <rect className={p.cls} x={at + (i ? 1 : 0)} y={0} width={Math.max(0, w - (i ? 1 : 0) - (i < parts.length - 1 ? 1 : 0))} height={22} rx={4}>
                <title>{`${p.name}: ${formatPounds(p.pence)} (${pct[i]}%)`}</title>
              </rect>
              {w > 40 && <text className="rc-in" x={at + 7} y={15.5}>{pct[i]}%</text>}
            </g>
          );
        })}
      </svg>
      <Legend items={parts.map((p) => ({ name: p.name, cls: p.cls, note: formatPounds(p.pence) }))} />
    </>
  );
}

function Ranked({ rows, cls = 'rc-costs', format = MONEY, label = 'Costs by type, largest first' }: { rows: ReportCost[]; cls?: string; format?: Format; label?: string }) {
  const max = Math.max(...rows.map((r) => r.cost_pence), 1);
  const row = 22, labelW = 148, valueW = 74, width = 420;
  const short = (s: string) => (s.length > 24 ? `${s.slice(0, 23)}…` : s);
  return (
    <svg className="rc-svg" viewBox={`0 0 ${width} ${rows.length * row + 4}`} role="img" aria-label={label}>
      {rows.map((r, i) => {
        const w = Math.max(2, ((width - labelW - valueW) * Math.max(0, r.cost_pence)) / max);
        const y = i * row + 4;
        return (
          <g key={r.category}>
            <text className="rc-name" x={labelW - 8} y={y + 11.5} textAnchor="end">{short(r.category)}</text>
            <path className={cls} d={`M${labelW},${y}H${labelW + w - 3}q3,0 3,3V${y + 11}q0,3 -3,3H${labelW}Z`}>
              <title>{`${r.category}: ${format.value(r.cost_pence)}`}</title>
            </path>
            <text className="rc-val" x={labelW + w + 6} y={y + 11.5}>{format.value(r.cost_pence)}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Chart({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <figure className="rpt-card">
      <figcaption><strong>{title}</strong><span>{sub}</span></figcaption>
      {children}
    </figure>
  );
}

export function ProfitReport({ rows, costs, statementHref, preview = false, attendance }: {
  /** One site, one September-to-August year, oldest month first. */
  rows: ReportRow[];
  costs: ReportCost[];
  statementHref: (id: string) => string;
  /** Finance's preview: some months are not published yet. */
  preview?: boolean;
  /** Places booked for the same year; left out when there are no weeks to show. */
  attendance?: Attendance | null;
}) {
  const last = rows.at(-1);
  if (!last) return null;
  const n = (v: number | string) => Number(v);
  const months = rows.map((r) => r.month);
  const share = rows.map((r) => n(r.school_share_pence));
  const best = rows[share.indexOf(Math.max(...share))]!;
  const inProfit = rows.filter((r) => n(r.profit_pence) > 0).length;
  const split = [
    { name: 'Running costs', cls: 'rc-costs', pence: n(last.cost_to_date_pence) },
    { name: 'School’s share', cls: 'rc-school', pence: n(last.school_share_to_date_pence) },
    { name: 'Onside’s share', cls: 'rc-onside', pence: n(last.onside_to_date_pence) },
  ];
  const splitAdds = split.every((p) => p.pence >= 0) && split.reduce((a, p) => a + p.pence, 0) === n(last.income_to_date_pence);
  const ranked = [...costs].map((c) => ({ ...c, cost_pence: n(c.cost_pence) })).sort((a, b) => b.cost_pence - a.cost_pence);
  const rates = [...new Set(rows.map((r) => r.school_share_bps).filter((b): b is number => b != null))].map((b) => `${Number((b / 100).toFixed(2))}%`);
  const period = rows.length === 1 ? formatMonth(months[0]!) : `${formatMonth(months[0]!)} to ${formatMonth(last.month)}`;

  return (
    <article className="rc">
      <header className="rc-head">
        <div>
          <p>{last.club} · profit share report</p>
          <h2>{last.site}, {yearLabel(last.year_start)}</h2>
          <p>{period}, from {rows.length} {preview ? '' : 'published '}{rows.length === 1 ? 'statement' : 'statements'}{preview ? ', including draft months that are not confirmed' : ''}.</p>
        </div>
        <div className="rc-hero">
          <span>School’s share so far</span>
          <strong>{formatPounds(last.school_share_to_date_pence)}</strong>
        </div>
      </header>

      <dl className="rc-tiles">
        <div><dt>Income so far</dt><dd>{formatPounds(last.income_to_date_pence)}</dd></div>
        <div><dt>Running costs so far</dt><dd>{formatPounds(last.cost_to_date_pence)}</dd></div>
        <div><dt>Profit so far</dt><dd>{formatPounds(last.profit_to_date_pence)}</dd></div>
        <div><dt>Share for {formatMonth(last.month)}</dt><dd>{formatPounds(last.school_share_pence)}</dd></div>
      </dl>

      <div className="rc-row3">
        <Chart title="School’s share each month" sub="What each month’s statement pays the school">
          <Columns months={months} series={[{ name: 'School’s share', cls: 'rc-school', values: share }]} label="School’s share each month" mark />
        </Chart>
        <Chart title="School’s share building up" sub="Running total since September">
          <Growth months={months} values={rows.map((r) => n(r.school_share_to_date_pence))} label="School’s share, running total" />
        </Chart>
        <Chart title="Income and running costs" sub="The gap between the two is the profit that is shared">
          <Legend items={[{ name: 'Income', cls: 'rc-income' }, { name: 'Running costs', cls: 'rc-costs' }]} />
          <Columns months={months} label="Income and running costs each month"
            series={[
              { name: 'Income', cls: 'rc-income', values: rows.map((r) => n(r.income_pence)) },
              { name: 'Running costs', cls: 'rc-costs', values: rows.map((r) => n(r.cost_pence)) },
            ]} />
        </Chart>
      </div>

      <div className="rc-flow">
        <figure className="rpt-card">
          <figcaption><strong>{splitAdds ? 'Where the income went' : 'In short'}</strong><span>{splitAdds ? `Every pound taken so far in ${yearLabel(last.year_start)}` : `${yearLabel(last.year_start)} so far`}</span></figcaption>
          {splitAdds && <Split parts={split} />}
          <ul className="rc-short">
            <li>The school’s share for {yearLabel(last.year_start)} stands at <strong>{formatPounds(last.school_share_to_date_pence)}</strong>.</li>
            {rows.length > 1 && <li>The strongest month so far was <strong>{formatMonth(best.month)}</strong>, with a share of {formatPounds(best.school_share_pence)}.</li>}
            <li>The club made a profit in <strong>{inProfit} of {rows.length}</strong> {rows.length === 1 ? 'month' : 'months'}.</li>
          </ul>
        </figure>
        {ranked.length > 0 && (
          <Chart title="Running costs by type" sub="Year so far, largest first">
            <Ranked rows={ranked} />
          </Chart>
        )}
        <figure className="rpt-card rc-notes">
          <figcaption><strong>Notes</strong><span>To help read these figures</span></figcaption>
          <ul>
            {rows.filter((r) => (r.school_note ?? '').trim()).map((r) => (
              <li key={r.statement_id}><strong>{formatMonth(r.month)}.</strong> {r.school_note}</li>
            ))}
            {rates.length > 0 && <li>The school receives <strong>{rates.join(', then ')}</strong> of each month’s profit.</li>}
            <li>The year runs from September to August. Each month’s figures come from that month’s statement.</li>
            {preview && <li>Months marked as drafts are shared for review. They are not confirmed and may change.</li>}
          </ul>
        </figure>
      </div>

      {attendance && Number(attendance.week_count) > 0 && <AttendanceSection a={attendance} />}

      <figure className="rpt-card">
        <figcaption><strong>The figures</strong><span>Taken from each month’s statement</span></figcaption>
        <div className="table-scroll">
          <table className="table rc-table rc-figures">
            <thead><tr><th>Month</th><th>Income</th><th>Running costs</th><th>Profit</th><th>School’s share</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.statement_id}>
                  <td><Link href={statementHref(r.statement_id)}>{formatMonth(r.month)}</Link>{r.is_preview && <span className="rc-draft">draft</span>}</td>
                  <td data-label="Income">{formatPounds(r.income_pence)}</td><td data-label="Running costs">{formatPounds(r.cost_pence)}</td>
                  <td data-label="Profit">{formatPounds(r.profit_pence)}</td><td data-label="School’s share">{formatPounds(r.school_share_pence)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th>Year so far</th>
                <td data-label="Income">{formatPounds(last.income_to_date_pence)}</td><td data-label="Running costs">{formatPounds(last.cost_to_date_pence)}</td>
                <td data-label="Profit">{formatPounds(last.profit_to_date_pence)}</td><td data-label="School’s share">{formatPounds(last.school_share_to_date_pence)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </figure>
      <p className="rc-foot">{preview ? `Preview prepared by ${last.club}. It includes months that are not published yet, so figures may change.` : `Prepared by ${last.club} from published statements only. The monthly statements remain the formal record.`}</p>
    </article>
  );
}

/** Fill as a whole percentage, for display beside counts that are shown in full. */
const fill = (booked: number, places: number) => (places > 0 ? `${Math.round((100 * booked) / places)}%` : '—');

function AttendanceSection({ a }: { a: Attendance }) {
  const weeks = a.weeks.map((w) => w.week_start);
  const top = a.clubs.filter((c) => Number(c.bookings) > 0).slice(0, 8);
  const period = Number(a.week_count) === 1 ? `the week of ${weekTick(weeks[0]!)}` : `${a.week_count} weeks, ${weekTick(weeks[0]!)} to ${weekTick(weeks.at(-1)!)}`;
  return (
    <>
      <h3 className="rc-part">Attendance <small>Places booked in {period}</small></h3>
      <dl className="rc-tiles">
        <div><dt>Places booked</dt><dd>{whole(Number(a.bookings))}</dd></div>
        <div><dt>Places available</dt><dd>{whole(Number(a.places))}</dd></div>
        <div><dt>Filled, where places are set</dt><dd>{fill(Number(a.booked_with_places), Number(a.places))}</dd></div>
        <div><dt>Busiest club</dt><dd className="is-text">{top[0]?.name ?? '—'}</dd></div>
      </dl>
      <div className="rc-row3">
        {a.weeks.length > 1 && (
          <Chart title="Places booked each week" sub="Every club and session added together">
            <Columns months={weeks} format={COUNT} label="Places booked each week" mark
              names={weeks.map((w) => ({ tick: weekTick(w), full: `Week of ${weekTick(w)}` }))}
              series={[{ name: 'Places booked', cls: 'rc-booked', values: a.weeks.map((w) => Number(w.bookings)) }]} />
          </Chart>
        )}
        <Chart title="Best attended clubs" sub="Places booked, most first">
          <Ranked cls="rc-booked" format={COUNT} label="Clubs by places booked, most first"
            rows={top.map((c) => ({ category: c.name, cost_pence: Number(c.bookings) }))} />
        </Chart>
        <Chart title="Places booked by day" sub="Which days of the week are busiest">
          <Columns months={a.days.map((d) => String(d.dow))} format={COUNT} label="Places booked by day of the week" mark
            names={a.days.map((d) => ({ tick: (DAYS[d.dow - 1] ?? '').slice(0, 3), full: DAYS[d.dow - 1] ?? '' }))}
            series={[{ name: 'Places booked', cls: 'rc-booked', values: a.days.map((d) => Number(d.bookings)) }]} />
        </Chart>
        <figure className={a.weeks.length > 1 ? 'rpt-card rc-span' : 'rpt-card'}>
          <figcaption><strong>Quietest sessions</strong><span>Lowest share of places filled, by club and day</span></figcaption>
          <table className="table rc-table rc-quiet">
            <thead><tr><th>Club and day</th><th>Booked</th><th>Filled</th></tr></thead>
            <tbody>
              {a.quietest.map((q) => (
                <tr key={`${q.name}${q.dow}`}>
                  <td>{q.name} <span className="rc-when">{DAYS[q.dow - 1]}</span></td>
                  <td>{whole(Number(q.bookings))} of {whole(Number(q.places))}</td>
                  <td>{fill(Number(q.bookings), Number(q.places))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </figure>
      </div>
    </>
  );
}

/** Rows for one site and year out of everything the caller may see. */
export function pickReport(all: ReportRow[], site?: string, year?: number) {
  const sites = [...new Map(all.map((r) => [r.site_id, r.site])).entries()].map(([id, name]) => ({ id, name }));
  const siteId = sites.find((s) => s.id === site)?.id ?? sites[0]?.id;
  const mine = all.filter((r) => r.site_id === siteId);
  const years = [...new Set(mine.map((r) => Number(r.year_start)))].sort((a, b) => b - a);
  const yearStart = years.find((y) => y === year) ?? years[0];
  const rows = mine.filter((r) => Number(r.year_start) === yearStart).sort((a, b) => a.month.localeCompare(b.month));
  return { sites, siteId, years, yearStart, rows };
}
