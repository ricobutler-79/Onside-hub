// Which day the staff rota opens on: today until 6pm (UK time), then the next day. Weekends roll
// on to Monday, so from 6pm on Friday the rota shows Monday.

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const ROTA_ROLLOVER_HOUR = 18;

export function londonNow(now: Date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

export function rotaStartDay(now: Date = new Date()): string {
  const { date, hour } = londonNow(now);
  let day = hour >= ROTA_ROLLOVER_HOUR ? addDays(date, 1) : date;
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 Sunday, 6 Saturday
  if (weekday === 6) day = addDays(day, 2);
  else if (weekday === 0) day = addDays(day, 1);
  return day;
}
