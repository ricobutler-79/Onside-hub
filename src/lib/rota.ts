// Rota and payroll: small pure helpers. Pay is worked out in the database
// (payroll_lines, confirm_shift_pay); these only format and mirror its rules.

import { csvFile, poundsCell } from './csv.ts';

export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "07:30:00" → "07:30". */
export function timeText(value: string): string {
  return value.slice(0, 5);
}

/** Minutes between two "HH:MM(:SS)" times on the same day. */
export function minutesBetween(start: string, end: string): number {
  const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return toMinutes(end) - toMinutes(start);
}

/** 165 → "2h 45m", 60 → "1h", 30 → "30m". */
export function durationText(minutes: number | null | undefined): string {
  if (minutes == null) return '—';
  const h = Math.floor(Math.abs(minutes) / 60);
  const m = Math.abs(minutes) % 60;
  const text = [h ? `${h}h` : '', m || !h ? `${m}m` : ''].filter(Boolean).join(' ');
  return minutes < 0 ? `−${text}` : text;
}

/** The parts of the day the rota is grouped into, in the order they happen. */
export const BANDS = ['breakfast', 'school_am', 'lunch', 'school_pm', 'after', 'late'] as const;
export type Band = (typeof BANDS)[number];
export const BAND_LABEL: Record<Band, string> = {
  breakfast: 'Breakfast', school_am: 'School AM', lunch: 'Lunch', school_pm: 'School PM', after: 'After-school clubs', late: 'Late session',
};

/**
 * What a part of the day is called. Wraparound's own afternoon sessions are the Kids Club and the
 * Late Kids Club; at schools they are after-school clubs. With both in view, both names are given.
 */
export function bandLabel(band: Band, streams: readonly ('wraparound' | 'schools')[]): string {
  const wraparound = streams.includes('wraparound');
  const schools = streams.includes('schools');
  if (band === 'after' && wraparound) return schools ? 'Kids Club / After-school clubs' : 'Kids Club';
  if (band === 'late' && wraparound) return schools ? 'Late Kids Club / Late session' : 'Late Kids Club';
  return BAND_LABEL[band];
}

/** Which part of the day a shift belongs to: by its session name first, then by its start time. */
export function sessionBand(label: string, startsAt: string): Band {
  const name = label.trim().toLowerCase();
  if (name.startsWith('breakfast') || name.startsWith('wam')) return 'breakfast';
  if (name.startsWith('lunch')) return 'lunch';
  if (name.startsWith('late')) return 'late';
  if (name.startsWith('after')) return 'after';
  const start = startsAt.slice(0, 5);
  if (start < '08:30') return 'breakfast';
  if (start < '12:00') return 'school_am';
  if (start < '15:00') return 'school_pm';
  return start < '16:30' ? 'after' : 'late';
}

/**
 * Wraparound or schools? Everything at a school we only coach at is schools. At a wraparound
 * site the school-day sessions (morning PE, the lunch club, afternoon PE) are schools too:
 * they are run for the school, separately from the breakfast, after-school and late clubs.
 */
export function shiftStream(siteIsWraparound: boolean, band: Band): 'wraparound' | 'schools' {
  if (!siteIsWraparound) return 'schools';
  return band === 'school_am' || band === 'lunch' || band === 'school_pm' ? 'schools' : 'wraparound';
}

/** "After-school club · Football" → "Football": the detail to show under a name, if any. */
export function sessionDetail(label: string, band: Band): string {
  const [first, ...rest] = label.split(' · ');
  if (rest.length) return rest.join(' · ');
  const plain = (first ?? '').trim().toLowerCase();
  const usual = ['breakfast', 'breakfast club', 'lunch', 'late session', 'after-school club'];
  return usual.includes(plain) || plain === BAND_LABEL[band].toLowerCase() ? '' : label;
}

/** Same rule as public.pay_period: 26 Nov – 25 Dec is "2026-12". */
export function payPeriod(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1 + (d >= 26 ? 1 : 0), 1)).toISOString().slice(0, 7);
}

/** "2026-12" → { start: "2026-11-26", end: "2026-12-25" }. */
export function periodRange(period: string): { start: string; end: string } {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return {
    start: new Date(Date.UTC(y, m - 2, 26)).toISOString().slice(0, 10),
    end: `${period}-25`,
  };
}

export function movePeriod(period: string, by: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The latest pay period that has ended — usually the one to work on. */
export function lastEndedPeriod(today = new Date().toISOString().slice(0, 10)): string {
  return movePeriod(payPeriod(today), -1);
}

export type PayrollCsvLine = {
  person_name: string;
  shift_date: string;
  site_name: string;
  label: string;
  basis: 'hourly' | 'salary' | null;
  hourly_pence: number | null;
  worked_minutes: number | null;
  break_minutes: number | null;
  amount_pence: number | null;
  reason: string | null;
};

/** The handover file for the payroll provider: one row per confirmed shift. */
export type HolidayCsvLine = {
  person_name: string;
  method: 'rolled_up' | 'termly' | 'none';
  rate_bp: number;
  from_period: string;
  to_period: string;
  earnings_pence: number;
  holiday_pence: number;
};

/**
 * The handover file: one row per confirmed shift, then one holiday pay row per person
 * paid in this period. Holiday pay is worked out by the database (holiday_pay_lines).
 */
export function payrollCsv(period: string, lines: PayrollCsvLine[], holiday: HolidayCsvLine[] = []): string {
  const shiftRows = [...lines]
    .sort((a, b) => a.person_name.localeCompare(b.person_name) || a.shift_date.localeCompare(b.shift_date))
    .map((l) => {
      const paid = l.worked_minutes != null && l.break_minutes != null ? l.worked_minutes - l.break_minutes : null;
      return [
        period, l.person_name, l.shift_date, l.site_name, l.label,
        l.basis === 'salary' ? 'Salaried' : 'Hourly',
        poundsCell(l.hourly_pence),
        l.worked_minutes ?? '', l.break_minutes ?? '',
        paid == null ? '' : (paid / 60).toFixed(2),
        poundsCell(l.amount_pence),
        l.reason ?? '',
      ];
    });
  const holidayRows = [...holiday]
    .sort((a, b) => a.person_name.localeCompare(b.person_name) || a.from_period.localeCompare(b.from_period))
    .map((h) => [
      period, h.person_name, '', '', `Holiday pay ${(h.rate_bp / 100).toFixed(2)}%`,
      'Holiday pay', '', '', '', '',
      poundsCell(h.holiday_pence),
      h.method === 'termly'
        ? `Built up from shifts in pay periods ${h.from_period} to ${h.to_period} (earnings £${(h.earnings_pence / 100).toFixed(2)})`
        : `Rolled up on earnings of £${(h.earnings_pence / 100).toFixed(2)}`,
    ]);
  return csvFile(
    ['Pay period', 'Employee', 'Date', 'Site', 'Session', 'Basis', 'Hourly rate (£)', 'Worked (mins)', 'Unpaid break (mins)', 'Paid (hours)', 'Pay (£)', 'Note'],
    [...shiftRows, ...holidayRows],
  );
}
