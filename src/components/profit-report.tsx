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
};
export type ReportCost = { category: string; cost_pence: number };

type Series = { name: string; cls: string; values: number[] };

const W = 640, H = 250, L = 50, R = 14, T = 18, B = 30;
const plotW = W - L - R, plotH = H - T - B;

/** A column with a 4px rounded data end and a square foot on the baseline. */
function column(x: number, w: number, y0: number, y1: number) {
  const r = Math.min(4, w / 2, Math.abs(y1 - y0));
  return y1 <= y0
    ? `M${x},${y0}V${y1 + r}q0,${-r} ${r},${-r}H${x + w - r}q${r},0 ${r},${r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}q0,${r} ${r},${r}H${x + w - r}q${r},0 ${r},${-r}V${y0}Z`;
}

function Frame({ ticks, y, children, label }: { ticks: number[]; y: (v: number) => number; children: React.ReactNode; label: string }) {
  return (
    <svg className="rc-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {ticks.map((t) => (
        <g key={t}>
          <line className={t === 0 ? 'rc-base' : 'rc-grid'} x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
          <text className="rc-tick" x={L - 8} y={y(t) + 4} textAnchor="end">{shortPounds(t)}</text>
        </g>
      ))}
      {children}
    </svg>
  );
}

function Columns({ months, series, label, mark }: { months: string[]; series: Series[]; label: string; mark?: boolean }) {
  const { min, max, ticks } = axis(series.flatMap((s) => s.values));
  const y = (v: number) => T + (plotH * (max - v)) / (max - min);
  const band = plotW / months.length;
  const barW = Math.max(6, Math.min(24, (band - 14) / series.length - 2));
  const groupW = series.length * barW + (series.length - 1) * 2;
  // Single series: name only the highest month and the latest, never every column.
  const only = series.length === 1 ? series[0]!.values : [];
  const top = only.indexOf(Math.max(...only));
  return (
    <Frame ticks={ticks} y={y} label={label}>
      {months.map((m, i) => {
        const x0 = L + band * i + (band - groupW) / 2;
        return (
          <g key={m}>
            {series.map((s, k) => (
              <path key={s.name} className={s.cls} d={column(x0 + k * (barW + 2), barW, y(0), y(s.values[i]!))}>
                <title>{`${formatMonth(m)}: ${s.name} ${formatPounds(s.values[i])}`}</title>
              </path>
            ))}
            {mark && (i === top || i === months.length - 1) && (
              <text className="rc-val" x={x0 + groupW / 2} y={only[i]! >= 0 ? y(only[i]!) - 6 : y(only[i]!) + 14} textAnchor="middle">
                {formatPounds(only[i])}
              </text>
            )}
            <text className="rc-tick" x={L + band * i + band / 2} y={H - 9} textAnchor="middle">{monthTick(m)}</text>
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
          <circle className="rc-dot" cx={x(i)} cy={y(v)} r={i === last ? 5 : 4}>
            <title>{`By the end of ${formatMonth(months[i]!)}: ${formatPounds(v)}`}</title>
          </circle>
          <text className="rc-tick" x={x(i)} y={H - 9} textAnchor="middle">{monthTick(months[i]!)}</text>
        </g>
      ))}
      <text className="rc-val" x={Math.min(x(last), W - R - 34)} y={y(values[last]!) - 11} textAnchor="middle">{formatPounds(values[last])}</text>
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
  const widths = parts.map((p) => (600 * p.pence) / total);
  const starts = widths.map((_, i) => widths.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <>
      <svg className="rc-split" viewBox="0 0 600 28" role="img"
        aria-label={parts.map((p, i) => `${p.name} ${pct[i]}%`).join(', ')}>
        {parts.map((p, i) => {
          const w = widths[i]!;
          const at = starts[i]!;
          if (w <= 0) return null;
          return (
            <g key={p.name}>
              <rect className={p.cls} x={at + (i ? 1 : 0)} y={0} width={Math.max(0, w - (i ? 1 : 0) - (i < parts.length - 1 ? 1 : 0))} height={28} rx={4}>
                <title>{`${p.name}: ${formatPounds(p.pence)} (${pct[i]}%)`}</title>
              </rect>
              {w > 46 && <text className="rc-in" x={at + 9} y={19}>{pct[i]}%</text>}
            </g>
          );
        })}
      </svg>
      <Legend items={parts.map((p) => ({ name: p.name, cls: p.cls, note: formatPounds(p.pence) }))} />
    </>
  );
}

function Ranked({ rows }: { rows: ReportCost[] }) {
  const max = Math.max(...rows.map((r) => r.cost_pence), 1);
  const row = 30, labelW = 178, valueW = 92, width = 640;
  const short = (s: string) => (s.length > 26 ? `${s.slice(0, 25)}…` : s);
  return (
    <svg className="rc-svg" viewBox={`0 0 ${width} ${rows.length * row + 4}`} role="img" aria-label="Costs by type, largest first">
      {rows.map((r, i) => {
        const w = Math.max(2, ((width - labelW - valueW) * Math.max(0, r.cost_pence)) / max);
        const y = i * row + 6;
        return (
          <g key={r.category}>
            <text className="rc-name" x={labelW - 10} y={y + 14} textAnchor="end">{short(r.category)}</text>
            <path className="rc-costs" d={`M${labelW},${y}H${labelW + w - 4}q4,0 4,4V${y + 14}q0,4 -4,4H${labelW}Z`}>
              <title>{`${r.category}: ${formatPounds(r.cost_pence)}`}</title>
            </path>
            <text className="rc-val" x={labelW + w + 8} y={y + 14}>{formatPounds(r.cost_pence)}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Chart({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <figure className="rc-card">
      <figcaption><strong>{title}</strong><span>{sub}</span></figcaption>
      {children}
    </figure>
  );
}

export function ProfitReport({ rows, costs, statementHref, preview = false }: {
  /** One site, one September-to-August year, oldest month first. */
  rows: ReportRow[];
  costs: ReportCost[];
  statementHref: (id: string) => string;
  /** Finance's preview: some months are not published yet. */
  preview?: boolean;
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
  const period = rows.length === 1 ? formatMonth(months[0]!) : `${formatMonth(months[0]!)} to ${formatMonth(last.month)}`;

  return (
    <article className="rc">
      <header className="rc-head">
        <div>
          <p>{last.club} · profit share report</p>
          <h2>{last.site}, {yearLabel(last.year_start)}</h2>
          <p>{period}, from {rows.length} {preview ? '' : 'published '}{rows.length === 1 ? 'statement' : 'statements'}{preview ? ', including months not yet published' : ''}.</p>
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
        <div><dt>Latest month’s share</dt><dd>{formatPounds(last.school_share_pence)}</dd><small>{formatMonth(last.month)}</small></div>
      </dl>

      <ul className="rc-short">
        <li>The school’s share for {yearLabel(last.year_start)} stands at <strong>{formatPounds(last.school_share_to_date_pence)}</strong>.</li>
        {rows.length > 1 && <li>The strongest month so far was <strong>{formatMonth(best.month)}</strong>, with a share of {formatPounds(best.school_share_pence)}.</li>}
        <li>The club made a profit in <strong>{inProfit} of {rows.length}</strong> {rows.length === 1 ? 'month' : 'months'}.</li>
      </ul>

      <div className="rc-grid2">
        <Chart title="School’s share each month" sub="What each month’s statement pays the school">
          <Columns months={months} series={[{ name: 'School’s share', cls: 'rc-school', values: share }]} label="School’s share each month" mark />
        </Chart>
        <Chart title="School’s share building through the year" sub="Running total since September">
          <Growth months={months} values={rows.map((r) => n(r.school_share_to_date_pence))} label="School’s share, running total" />
        </Chart>
        <Chart title="Income and running costs each month" sub="The gap between the two is the profit that is shared">
        <Legend items={[{ name: 'Income', cls: 'rc-income' }, { name: 'Running costs', cls: 'rc-costs' }]} />
        <Columns months={months} label="Income and running costs each month"
          series={[
            { name: 'Income', cls: 'rc-income', values: rows.map((r) => n(r.income_pence)) },
            { name: 'Running costs', cls: 'rc-costs', values: rows.map((r) => n(r.cost_pence)) },
          ]} />
        </Chart>
        <div className="rc-stack">
        {splitAdds && (
          <Chart title="Where the income went" sub={`Every pound taken so far in ${yearLabel(last.year_start)}`}>
            <Split parts={split} />
          </Chart>
        )}
        {ranked.length > 0 && (
          <Chart title="Running costs by type" sub="Year so far, largest first">
            <Ranked rows={ranked} />
          </Chart>
        )}
        </div>
      </div>

      <figure className="rc-card">
        <figcaption><strong>The figures</strong><span>Taken from each month’s statement</span></figcaption>
        <div className="table-scroll">
          <table className="table rc-table">
            <thead><tr><th>Month</th><th>Income</th><th>Running costs</th><th>Profit</th><th>School’s share</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.statement_id}>
                  <td><Link href={statementHref(r.statement_id)}>{formatMonth(r.month)}</Link></td>
                  <td>{formatPounds(r.income_pence)}</td><td>{formatPounds(r.cost_pence)}</td>
                  <td>{formatPounds(r.profit_pence)}</td><td>{formatPounds(r.school_share_pence)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th>Year so far</th>
                <td>{formatPounds(last.income_to_date_pence)}</td><td>{formatPounds(last.cost_to_date_pence)}</td>
                <td>{formatPounds(last.profit_to_date_pence)}</td><td>{formatPounds(last.school_share_to_date_pence)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </figure>
      <p className="rc-foot">{preview ? `Preview prepared by ${last.club}. It includes months that are not published yet, so figures may change.` : `Prepared by ${last.club} from published statements only. The monthly statements remain the formal record.`}</p>
    </article>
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
