import { CalendarDays, Coffee, MapPin, Moon, School, Shapes, Sparkles, Sun, Utensils } from 'lucide-react';
import { BAND_LABEL, durationText, minutesBetween, sessionBand, timeText, type Band } from '@/lib/rota';

/** One day of someone's rota, as worked out by the page that shows it. */
export type RotaCardDay = {
  date: string;
  own: { id: string; site_id: string; starts_at: string; ends_at: string; label: string; break_minutes: number }[];
  closed?: string;
  schoolHoliday?: string;
  minutes: number;
  kind: string;
  isToday: boolean;
};

const worked = (s: RotaCardDay['own'][number]) => minutesBetween(s.starts_at, s.ends_at) - s.break_minutes;
type Span = { starts_on: string; ends_on: string; label?: string };
type DayShift = RotaCardDay['own'][number] & { shift_date: string };

/** Days from `from` for `count` days: shifts, leave, closures, bank and school holidays. */
export function buildRotaDays<S extends DayShift>(input: {
  from: string; count: number; today: string; shifts: S[]; leave: Span[]; closures: Span[]; school: Span[]; bank: Map<string, string>;
}) {
  const within = (date: string, spans: Span[]) => spans.find((x) => x.starts_on <= date && x.ends_on >= date);
  return Array.from({ length: input.count }, (_, i) => {
    const date = new Date(Date.parse(`${input.from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    const own = input.shifts.filter((x) => x.shift_date === date);
    const onLeave = Boolean(within(date, input.leave));
    const closed = within(date, input.closures)?.label ?? input.bank.get(date);
    const schoolHoliday = within(date, input.school)?.label;
    const minutes = own.reduce((n, x) => n + worked(x), 0);
    const kind = own.length ? 'work' : onLeave ? 'leave' : closed ? 'closed' : 'off';
    return { date, own, onLeave, closed, schoolHoliday, minutes, kind, isToday: date === input.today };
  });
}

const BAND_ICON: Record<Band, typeof Sun> = { breakfast: Sun, school_am: School, lunch: Utensils, school_pm: School, after: Shapes, late: Moon };
const SHORT_BAND: Record<Band, string> = { ...BAND_LABEL, after: 'After school', late: 'Late' };
const fmt = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });

/** Names for the deck's day dots, e.g. "Mon 14 Dec". */
export const dayLabels = (days: { date: string }[]) => days.map((d) => fmt(d.date, { weekday: 'short', day: 'numeric', month: 'short' }));

/**
 * The collectible day cards: the Onside portal's "Your rota", and the same cards on a staff
 * member's profile in the hub. Display only.
 */
export function RotaCards({ days, siteName }: { days: RotaCardDay[]; siteName: Map<string, string> }) {
  // The back shows the total for the Monday-to-Sunday week each day falls in (of the days shown).
  const mondayOf = (date: string) => {
    const t = Date.parse(`${date}T12:00:00Z`);
    return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
  };
  const weekTotal = new Map<string, number>();
  for (const d of days) weekTotal.set(mondayOf(d.date), (weekTotal.get(mondayOf(d.date)) ?? 0) + d.minutes);
  return (
    <>
      {days.map((d, i) => {
              const first = d.own[0];
              const band = first ? sessionBand(first.label, first.starts_at) : null;
              const TypeIcon = band ? BAND_ICON[band] : d.kind === 'leave' ? CalendarDays : Coffee;
              const sites = [...new Set(d.own.map((s) => siteName.get(s.site_id) ?? 'Shift'))];
              return (
              <article key={d.date} role="listitem" tabIndex={0} className={`rc-card is-${d.kind}${d.isToday ? ' is-today' : ''}`}
                aria-label={`${fmt(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${d.own.length ? `${d.own.length} shift${d.own.length === 1 ? '' : 's'}` : d.kind === 'leave' ? 'annual leave' : d.closed ?? 'day off'}`}>
                <div className="rc-float">
                <div className="rc-flip">
                <div className="rc-card-frame rc-front">
                  <span className="rc-glare" aria-hidden="true" />
                  <header className="rc-card-head">
                    <span className="rc-name"><b>{fmt(d.date, { weekday: 'short' })}</b><small>{fmt(d.date, { day: 'numeric', month: 'short' })}</small></span>
                    <span className="rc-stat"><small>Hours</small><b>{d.minutes ? durationText(d.minutes) : '0'}</b></span>
                  </header>

                  <div className="rc-art">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/brand/onside-coaching-reverse.png" alt="" width={2048} height={884} />
                    <span className="rc-type"><TypeIcon size={13} aria-hidden="true" /> {band ? SHORT_BAND[band] : d.kind === 'leave' ? 'Leave' : d.kind === 'closed' ? 'Closed' : 'Rest day'}</span>
                    {d.isToday && <span className="rc-today"><Sparkles size={12} aria-hidden="true" /> Today</span>}
                    <span className="rc-big" aria-hidden="true">{fmt(d.date, { day: 'numeric' })}</span>
                  </div>

                  <div className="rc-plate">
                    <strong>
                      {d.own.length ? sites.join(' + ')
                        : d.kind === 'leave' ? 'Annual leave'
                          : d.kind === 'closed' ? d.closed
                            : 'Day off'}
                    </strong>
                    <span>
                      {d.own.length ? `${d.own.length} shift${d.own.length === 1 ? '' : 's'}`
                        : d.kind === 'leave' ? 'Enjoy your time off'
                          : d.kind === 'closed' ? 'Club closed'
                            : 'Nothing booked'}
                    </span>
                  </div>

                  <ul className="rc-moves">
                    {d.own.map((s) => {
                      const MoveIcon = BAND_ICON[sessionBand(s.label, s.starts_at)];
                      return (
                        <li key={s.id}>
                          <span className="rc-move-icon"><MoveIcon size={15} aria-hidden="true" /></span>
                          <span className="rc-move-text">
                            <strong>{timeText(s.starts_at)}–{timeText(s.ends_at)}</strong>
                            <small>{sites.length > 1 && <><MapPin size={11} aria-hidden="true" /> {siteName.get(s.site_id) ?? ''} · </>}{s.label}{s.break_minutes > 0 ? ` · ${s.break_minutes} min break` : ''}</small>
                          </span>
                          <span className="rc-move-len">{durationText(worked(s))}</span>
                        </li>
                      );
                    })}
                    {!d.own.length && <li className="rc-empty">{d.kind === 'off' ? 'Recharge. See you soon.' : '—'}</li>}
                  </ul>

                  <footer className="rc-card-foot">
                    <span>{d.schoolHoliday ? `School holiday · ${d.schoolHoliday}` : 'Term time'}</span>
                    <span className="rc-set">Onside · {String(i + 1).padStart(2, '0')}/{days.length}</span>
                  </footer>
                </div>

                {/* The back of the card: the day in detail and the week's total. */}
                <div className="rc-card-frame rc-back" aria-hidden="true">
                  <header className="rc-back-head">
                    <small>Your day</small>
                    <b>{fmt(d.date, { weekday: 'long' })}</b>
                    <span>{fmt(d.date, { day: 'numeric', month: 'long' })}</span>
                  </header>
                  <ol className="rc-plan">
                    {d.own.map((s) => (
                      <li key={s.id}>
                        <strong>{timeText(s.starts_at)}<small>to {timeText(s.ends_at)}</small></strong>
                        <span>
                          <b>{siteName.get(s.site_id) ?? 'Shift'}</b>
                          <small>{s.label}{s.break_minutes > 0 ? ` · ${s.break_minutes} min break` : ''}</small>
                        </span>
                        <em>{durationText(worked(s))}</em>
                      </li>
                    ))}
                    {!d.own.length && (
                      <li className="rc-plan-empty">
                        {d.kind === 'leave' ? 'Annual leave. Enjoy your time off.' : d.kind === 'closed' ? `${d.closed ?? 'Closed'}. No clubs today.` : 'Nothing booked. Enjoy your day.'}
                      </li>
                    )}
                  </ol>
                  <div className="rc-totals">
                    <span><small>Today</small><b>{d.minutes ? durationText(d.minutes) : '0'}</b></span>
                    <span><small>This week</small><b>{durationText(weekTotal.get(mondayOf(d.date)) ?? 0) || '0'}</b></span>
                  </div>
                  <footer className="rc-card-foot">
                    <span>Can’t make it? Tell your manager</span>
                    <span className="rc-set">Tap to turn back</span>
                  </footer>
                </div>
                </div>
                </div>
              </article>
              );
            })}
    </>
  );
}
