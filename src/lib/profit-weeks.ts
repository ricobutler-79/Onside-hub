// Profit share weekly sales: week numbers and reading a paste. The split between months and every
// amount is worked out by the database (profit_week_plan, save_week_sales); nothing here does sums.

import { parsePounds } from './profit-share.ts';

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The Monday on or before 1 September: 2026 → "2026-08-31". Must match public.profit_year_start. */
export function yearStart(year: number): string {
  const first = Date.UTC(year, 8, 1);
  return iso(first - ((new Date(first).getUTCDay() + 6) % 7) * DAY);
}

/** How many weeks the year has (52 or 53): the last one contains 31 August. */
export function weeksInYear(year: number): number {
  return Math.floor((Date.UTC(year + 1, 7, 31) - Date.parse(`${yearStart(year)}T00:00:00Z`)) / (7 * DAY)) + 1;
}

/** Week 1 of 2026 → "2026-08-31", week 2 → "2026-09-07". */
export function weekStart(year: number, week: number): string {
  return iso(Date.parse(`${yearStart(year)}T00:00:00Z`) + (week - 1) * 7 * DAY);
}

/** The September-to-August year a date falls in: "2026-12-06" → 2026, "2027-03-01" → 2026. */
export function profitYear(day: string): number {
  const [y, m] = day.split('-').map(Number) as [number, number];
  return m >= 9 ? y : y - 1;
}

/** The Monday of the week a date is in. */
function mondayOf(day: string): string {
  const ms = Date.parse(`${day}T00:00:00Z`);
  return iso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY);
}

/** "31/08/2026", "31/8/26" or "2026-08-31" → "2026-08-31"; null if it isn't a real date. */
function readDate(text: string): string | null {
  const uk = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text);
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const parts = uk ? [uk[3]!.length === 2 ? `20${uk[3]}` : uk[3]!, uk[2]!, uk[1]!] : plain ? [plain[1]!, plain[2]!, plain[3]!] : null;
  if (!parts) return null;
  const day = `${parts[0]}-${parts[1]!.padStart(2, '0')}-${parts[2]!.padStart(2, '0')}`;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) || iso(ms) !== day ? null : day;
}

export type PastedWeek = { week_start: string; amount_pence: number };

/**
 * Reads pasted weekly sales for a year. Each line is one week, in any of these shapes
 * (tabs from a spreadsheet or spaces):
 *   5  1,234.56           week number, then the amount
 *   Week 5  £1,234.56
 *   28/09/2026  1234.56   the week's Monday (any day in the week is moved to its Monday)
 *   1234.56               just amounts, one per line, starting at `firstWeek`; a blank line skips a week
 * A heading line is ignored. Returns the weeks, or a message saying which line couldn't be read.
 */
export function readWeeklySales(text: string, year: number, firstWeek = 1): PastedWeek[] | string {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  while (lines.length && !lines.at(-1)) lines.pop();
  while (lines.length && !lines[0]) lines.shift();
  if (lines.length && !/\d/.test(lines[0]!)) lines.shift(); // heading
  if (lines.length && /^(week|wk|w\/?[bc])\b[^0-9]*$/i.test(lines[0]!)) lines.shift();
  if (!lines.length) return 'Paste at least one week’s sales.';

  const last = weeksInYear(year);
  const weeks = new Map<string, number>();
  let next = firstWeek;
  for (const [index, line] of lines.entries()) {
    const fail = (why: string) => `Line ${index + 1} (“${line.slice(0, 40)}”): ${why}`;
    const cells = line.split(/\s+/).filter(Boolean);
    if (!cells.length) { next += 1; continue; } // a blank line in a column of amounts is a week with no figure
    const amount = parsePounds(cells.at(-1)!);
    if (amount === null) return fail('the last thing on the line should be the amount, like 1,234.56.');
    const keys = cells.slice(0, -1).filter((c) => !/^(week|wk|w\/?[bc]|£)$/i.test(c));

    let start: string;
    const date = keys.map(readDate).find((d) => d);
    if (date) {
      start = mondayOf(date);
    } else {
      let week = next;
      if (keys.length) {
        const match = /^(?:week|wk|w)?\s*(\d{1,2})$/i.exec(keys[0]!);
        if (!match) return fail('start the line with a week number or the week’s Monday.');
        week = Number(match[1]);
      } else {
        next += 1;
      }
      if (week < 1 || week > last) return fail(`week numbers run from 1 to ${last}.`);
      start = weekStart(year, week);
    }
    if (weeks.has(start)) return fail('that week is in the paste twice.');
    weeks.set(start, amount);
  }
  if (weeks.size > 60) return 'Paste up to 60 weeks at a time.';
  return [...weeks].map(([week_start, amount_pence]) => ({ week_start, amount_pence }));
}

export const standingBasisLabels = {
  fixed: 'A set amount each month',
  percent_of_staffing: '% of staff wages',
  percent_of_profit: '% of profit (corporation tax)',
} as const;
export type StandingBasis = keyof typeof standingBasisLabels;

/** One row of public.profit_week_plan: a week, or one month's part of a split week. */
export type WeekPlanRow = {
  week_start: string;
  week_no: number;
  month: string;
  part_from: string;
  part_to: string;
  weight: number;
  week_weight: number;
  is_split: boolean;
  week_pence: number | null;
  part_pence: number | null;
  overridden: boolean;
  month_status: 'draft' | 'ready' | 'published' | null;
};
