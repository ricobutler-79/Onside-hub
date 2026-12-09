// Geometry for the profit share report's charts. Presentation only: every amount plotted is a
// stored figure from a published statement or a total worked out in the database.

/** A tidy axis: round steps covering the data, always including zero. Amounts are whole pence. */
export function axis(values: number[], target = 4): { min: number; max: number; ticks: number[] } {
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  const span = hi - lo || 100;
  const rough = span / target;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step || step;
  const ticks: number[] = [];
  for (let t = min; t <= max + step / 2; t += step) ticks.push(Math.round(t));
  return { min, max, ticks };
}

/** Axis label for an amount in pence: £0, £500, £2k, £2.5k, £1.2m. */
export function shortPounds(pence: number): string {
  const pounds = pence / 100;
  const abs = Math.abs(pounds);
  const sign = pounds < 0 ? '−' : '';
  const trim = (n: number) => String(Number(n.toFixed(1)));
  if (abs >= 1_000_000) return `${sign}£${trim(abs / 1_000_000)}m`;
  if (abs >= 1_000) return `${sign}£${trim(abs / 1_000)}k`;
  return `${sign}£${Math.round(abs)}`;
}

/** Whole-number percentages of a total that still add up to 100 (largest remainders). */
export function shares(parts: number[]): number[] {
  const total = parts.reduce((a, b) => a + b, 0);
  if (total <= 0 || parts.some((p) => p < 0)) return parts.map(() => 0);
  const exact = parts.map((p) => (p / total) * 100);
  const floor = exact.map(Math.floor);
  let left = 100 - floor.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - floor[i]!, i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left-- <= 0) break; floor[i]! += 1; }
  return floor;
}

/** "2026-11-01" → "Nov". */
export const monthTick = (month: string) =>
  new Date(`${month.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });

/** The September-to-August year a report covers: 2026 → "2026/27". */
export const yearLabel = (yearStart: number) => `${yearStart}/${String((yearStart + 1) % 100).padStart(2, '0')}`;
