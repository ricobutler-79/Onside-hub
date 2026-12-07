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

/** The week number of a Monday in a year ("2026-09-07" in 2026 → 2); null if it isn't one of that year's weeks. */
export function weekNumber(year: number, monday: string): number | null {
  const weeks = (Date.parse(`${monday}T00:00:00Z`) - Date.parse(`${yearStart(year)}T00:00:00Z`)) / (7 * DAY);
  return Number.isInteger(weeks) && weeks >= 0 && weeks < weeksInYear(year) ? weeks + 1 : null;
}

/** The Friday of a week: "2026-08-31" → "2026-09-04". */
export function fridayOf(monday: string): string {
  return iso(Date.parse(`${monday}T00:00:00Z`) + 4 * DAY);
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

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

/** Does a paste look like the booking system's weekly report (day columns and a Totals row)? */
export function looksLikeWeekReport(text: string): boolean {
  const cells = text.split(/[\n\t]/).map((c) => c.trim().toLowerCase());
  return cells.includes('totals') && cells.some((c) => WEEKDAYS.includes(c));
}

/**
 * Reads one week's report as pasted from the booking system: day columns across the top, activities,
 * then a "Totals" row with bookings per day and the gross. Returns the week's gross and the weekdays
 * that traded (1 = Monday … 5 = Friday): a day with no bookings didn't trade. Nothing is worked out
 * here beyond reading those cells.
 */
export function readWeekReport(text: string): { amount_pence: number; traded_days: number[] } | string {
  const cells = text.replace(/\r/g, '').split(/[\n\t]/).map((c) => c.trim()).filter(Boolean);
  const lower = cells.map((c) => c.toLowerCase());
  const totals = lower.lastIndexOf('totals');
  if (totals < 0) return 'That report has no “Totals” row. Copy the whole report, down to Totals.';
  const days = [...new Set(lower.slice(0, totals).filter((c) => WEEKDAYS.includes(c)).map((c) => WEEKDAYS.indexOf(c) + 1))];
  if (!days.length) return 'That report has no day columns (Monday to Friday).';

  const after = cells.slice(totals + 1, totals + 2 + days.length);
  const grossAt = after.findIndex((c) => c.startsWith('£') || c.startsWith('-£'));
  const gross = grossAt < 0 ? null : parsePounds(after[grossAt]!);
  if (gross === null) return 'Couldn’t find the gross total (like £2,060.00) on the Totals row.';
  const counts = after.slice(0, grossAt);
  if (counts.length !== days.length || counts.some((c) => !/^\d{1,6}$/.test(c))) {
    return 'The Totals row should have one bookings figure for each day, then the gross.';
  }
  const traded = days.filter((_, i) => Number(counts[i]) > 0).sort();
  return { amount_pence: gross, traded_days: traded.length ? traded : [...days].sort() };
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
  /** Weekdays the week traded (1 = Monday), when finance or a pasted report said so. */
  traded_days: number[] | null;
};
