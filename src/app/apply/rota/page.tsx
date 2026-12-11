import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, Layers, MapPin, Moon, School, Shapes, Sparkles, Sun, Utensils, Coffee } from 'lucide-react';
import { ApplicantShell } from '@/components/applicant-shell';
import { MyPayCard, type MyPay } from '@/components/my-pay';
import { BackLink, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { BAND_LABEL, durationText, minutesBetween, sessionBand, timeText, type Band } from '@/lib/rota';
import type { Shift } from '@/lib/types';

export const metadata = { title: 'Your rota' };

type MyShift = Pick<Shift, 'id' | 'site_id' | 'shift_date' | 'starts_at' | 'ends_at' | 'label' | 'break_minutes'>;
type Span = { starts_on: string; ends_on: string; label?: string };

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => iso(new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY));
const londonToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const mondayOf = (date: string) => {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((day + 6) % 7));
};
const fmt = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const worked = (s: MyShift) => minutesBetween(s.starts_at, s.ends_at) - s.break_minutes;
const BAND_ICON: Record<Band, typeof Sun> = { breakfast: Sun, school_am: School, lunch: Utensils, school_pm: School, after: Shapes, late: Moon };
const SHORT_BAND: Record<Band, string> = { ...BAND_LABEL, after: 'After school', late: 'Late' };

/**
 * A member of staff's rota as cards: one card per day to swipe through, or a week
 * planner. Row level security returns only their own planned shifts and approved leave.
 */
export default async function MyRotaPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  const today = londonToday();
  const view = param(query.view) === 'week' ? 'week' : 'days';
  const weekParam = param(query.week);
  const weekStart = mondayOf(weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? weekParam : today);
  const from = view === 'week' ? weekStart : today;
  const to = addDays(from, view === 'week' ? 6 : 13);

  const [shiftsResult, sitesResult, leaveResult, bankResult, closureResult, schoolResult, payResult] = await Promise.all([
    supabase.from('shifts').select('id, site_id, shift_date, starts_at, ends_at, label, break_minutes')
      .eq('status', 'planned').gte('shift_date', from).lte('shift_date', to).order('shift_date').order('starts_at'),
    supabase.from('sites').select('id, name'),
    supabase.from('leave_requests').select('starts_on, ends_on').eq('status', 'approved').lte('starts_on', to).gte('ends_on', from),
    supabase.from('bank_holidays').select('day, label').gte('day', from).lte('day', to),
    supabase.from('leave_closures').select('starts_on, ends_on, label').lte('starts_on', to).gte('ends_on', from),
    supabase.from('school_holidays').select('starts_on, ends_on, label').lte('starts_on', to).gte('ends_on', from),
    supabase.rpc('my_pay'),
  ]);
  const pay = ((payResult.data ?? []) as MyPay[])[0];
  const shifts = (shiftsResult.data ?? []) as MyShift[];
  const siteName = new Map(((sitesResult.data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
  const leave = (leaveResult.data ?? []) as Span[];
  const bank = new Map(((bankResult.data ?? []) as { day: string; label: string }[]).map((b) => [b.day, b.label]));
  const closures = (closureResult.data ?? []) as Span[];
  const school = (schoolResult.data ?? []) as Span[];
  const within = (date: string, spans: Span[]) => spans.find((s) => s.starts_on <= date && s.ends_on >= date);

  const days = Array.from({ length: view === 'week' ? 7 : 14 }, (_, i) => {
    const date = addDays(from, i);
    const own = shifts.filter((s) => s.shift_date === date);
    const onLeave = Boolean(within(date, leave));
    const closed = within(date, closures)?.label ?? bank.get(date);
    const schoolHoliday = within(date, school)?.label;
    const minutes = own.reduce((n, s) => n + worked(s), 0);
    const kind = own.length ? 'work' : onLeave ? 'leave' : closed ? 'closed' : 'off';
    return { date, own, onLeave, closed, schoolHoliday, minutes, kind, isToday: date === today };
  });
  const weekMinutes = days.reduce((n, d) => n + d.minutes, 0);
  const shiftCount = days.reduce((n, d) => n + d.own.length, 0);
  const tab = (key: 'days' | 'week') => (key === 'days' ? '?' : `?view=week&week=${weekStart}`);

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <div className="rc-stage">
      <header className="rc-top">
        <div>
          <span className="rc-eyebrow">Onside portal</span>
          <h1>Your rota</h1>
        </div>
        <nav className="rc-switch" aria-label="Rota view">
          <Link href={tab('days')} aria-current={view === 'days' ? 'page' : undefined}><Layers size={16} aria-hidden="true" /> Cards</Link>
          <Link href={tab('week')} aria-current={view === 'week' ? 'page' : undefined}><CalendarDays size={16} aria-hidden="true" /> Week</Link>
        </nav>
      </header>

      {view === 'days' ? (
        <>
          <p className="rc-hint">Swipe through your next two weeks · {shiftCount} shift{shiftCount === 1 ? '' : 's'}{weekMinutes ? ` · ${durationText(weekMinutes)}` : ''}</p>
          <div className="rc-deck" role="list" aria-label="Your next 14 days">
            {days.map((d, i) => {
              const first = d.own[0];
              const band = first ? sessionBand(first.label, first.starts_at) : null;
              const TypeIcon = band ? BAND_ICON[band] : d.kind === 'leave' ? CalendarDays : Coffee;
              const sites = [...new Set(d.own.map((s) => siteName.get(s.site_id) ?? 'Shift'))];
              return (
              <article key={d.date} role="listitem" className={`rc-card is-${d.kind}${d.isToday ? ' is-today' : ''}`}
                aria-label={`${fmt(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${d.own.length ? `${d.own.length} shift${d.own.length === 1 ? '' : 's'}` : d.kind === 'leave' ? 'annual leave' : d.closed ?? 'day off'}`}>
                <div className="rc-float">
                <div className="rc-card-frame">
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
                </div>
              </article>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="rc-weeknav">
            <Link href={`?view=week&week=${addDays(weekStart, -7)}`} aria-label="Previous week"><ChevronLeft size={20} aria-hidden="true" /></Link>
            <div>
              <strong>{fmt(weekStart, { day: 'numeric', month: 'short' })} – {fmt(addDays(weekStart, 6), { day: 'numeric', month: 'short', year: 'numeric' })}</strong>
              <span>{shiftCount} shift{shiftCount === 1 ? '' : 's'}{weekMinutes ? ` · ${durationText(weekMinutes)}` : ''}</span>
            </div>
            <Link href={`?view=week&week=${addDays(weekStart, 7)}`} aria-label="Next week"><ChevronRight size={20} aria-hidden="true" /></Link>
          </div>
          {weekStart !== mondayOf(today) && <p className="rc-hint"><Link href={`?view=week&week=${mondayOf(today)}`}>Back to this week</Link></p>}
          <ol className="rc-week">
            {days.map((d) => (
              <li key={d.date} className={`is-${d.kind}${d.isToday ? ' is-today' : ''}`}>
                <div className="rc-week-day">
                  <span>{fmt(d.date, { weekday: 'short' })}</span>
                  <strong>{fmt(d.date, { day: 'numeric' })}</strong>
                </div>
                <div className="rc-week-body">
                  {d.own.map((s) => (
                    <div key={s.id} className="rc-block">
                      <strong>{timeText(s.starts_at)}–{timeText(s.ends_at)}</strong>
                      <span>{siteName.get(s.site_id) ?? ''} · {s.label}</span>
                    </div>
                  ))}
                  {!d.own.length && (
                    <span className="rc-week-off">
                      {d.kind === 'leave' ? 'Annual leave' : d.kind === 'closed' ? d.closed : 'Day off'}
                    </span>
                  )}
                  {d.schoolHoliday && <small className="rc-week-tag">School holiday</small>}
                </div>
                <span className="rc-week-hours">{d.minutes ? durationText(d.minutes) : ''}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="rc-note">Can’t make a shift? Tell your manager as soon as you can.</p>
      </div>
      {pay && <MyPayCard pay={pay} />}
    </ApplicantShell>
  );
}
