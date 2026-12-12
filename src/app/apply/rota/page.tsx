import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import { ApplicantShell } from '@/components/applicant-shell';
import { MyPayCard, type MyPay } from '@/components/my-pay';
import { RotaCards, buildRotaDays, dayLabels } from '@/components/rota-cards';
import { RotaDeck } from '@/components/rota-deck';
import { BackLink, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { durationText, timeText } from '@/lib/rota';
import { londonNow, rotaStartDay } from '@/lib/rota-day';
import type { Shift } from '@/lib/types';

export const metadata = { title: 'Your rota' };

type MyShift = Pick<Shift, 'id' | 'site_id' | 'shift_date' | 'starts_at' | 'ends_at' | 'label' | 'break_minutes'>;
type Span = { starts_on: string; ends_on: string; label?: string };

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => iso(new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY));
const mondayOf = (date: string) => {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((day + 6) % 7));
};
const fmt = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });


/**
 * A member of staff's rota as cards: one card per day to swipe through, or a week
 * planner. Row level security returns only their own planned shifts and approved leave.
 */
export default async function MyRotaPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  // From 6pm the rota moves on to the next day (Friday evening and weekends show Monday).
  const realToday = londonNow().date;
  const today = rotaStartDay();
  const view = param(query.view) === 'week' ? 'week' : 'days';
  const weekParam = param(query.week);
  const weekStart = mondayOf(weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? weekParam : today);
  // Cards: pick a week up to the end of term. This week starts today; later weeks run Monday to Sunday.
  const thisMonday = mondayOf(today);
  const { data: nextBreak } = await supabase.from('school_holidays').select('starts_on, label')
    .gt('starts_on', today).order('starts_on').limit(1).maybeSingle();
  const termEnd = nextBreak ? addDays((nextBreak as { starts_on: string }).starts_on, -1) : addDays(thisMonday, 7 * 8 - 1);
  const pickWeeks: string[] = [];
  for (let w = thisMonday; w <= termEnd && pickWeeks.length < 20; w = addDays(w, 7)) pickWeeks.push(w);
  const cardWeek = pickWeeks.includes(weekStart) ? weekStart : thisMonday;
  const from = view === 'week' ? weekStart : cardWeek === thisMonday ? today : cardWeek;
  const to = addDays(from, 6);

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
  const days = buildRotaDays({ from, count: 7, today: realToday, shifts, leave, closures, school, bank });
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
          <nav className="rc-weeks" aria-label="Choose a week">
            {pickWeeks.map((w) => (
              <Link key={w} href={w === thisMonday ? '?' : `?week=${w}`} aria-current={w === cardWeek ? 'page' : undefined}>
                <small>{w === mondayOf(realToday) ? 'This week' : w === addDays(mondayOf(realToday), 7) ? 'Next week' : 'Week of'}</small>
                <strong>{fmt(w, { day: 'numeric', month: 'short' })}</strong>
              </Link>
            ))}
          </nav>
          <p className="rc-hint">
            {cardWeek === thisMonday ? (today === realToday ? 'Rest of this week' : `From ${fmt(today, { weekday: 'long' })}`) : `Week of ${fmt(cardWeek, { day: 'numeric', month: 'short' })}`} · {shiftCount} shift{shiftCount === 1 ? '' : 's'}{weekMinutes ? ` · ${durationText(weekMinutes)}` : ''}
            {nextBreak ? ` · Term ends ${fmt(termEnd, { day: 'numeric', month: 'short' })}` : ''}
          </p>
          <RotaDeck labels={dayLabels(days)} label="Your rota, day by day">
            <RotaCards days={days} siteName={siteName} />
          </RotaDeck>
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
