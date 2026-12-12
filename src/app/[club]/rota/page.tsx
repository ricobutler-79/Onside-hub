import Link from 'next/link';
import {
  AlertTriangle, BellRing, CalendarDays, CircleCheck, ChevronDown, ChevronLeft, ChevronRight, CopyPlus, Link2, Mail, Moon, Plus, School, Settings2,
  Shapes, SlidersHorizontal, Sun, UserMinus, Utensils, Wallet, X,
} from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { RotaFilters } from '@/components/rota-filters';
import { Field, Flash, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import { matchRotaName } from '@/lib/rota-names';
import { findClashes, type ClashShift } from '@/lib/rota-clashes';
import { addWeeks, isMonday, mondayOf } from '@/lib/pulse/weeks';
import { BANDS, bandLabel, durationText, minutesBetween, sessionBand, sessionDetail, shiftStream, timeText, type Band } from '@/lib/rota';
import type { Shift, Site } from '@/lib/types';
import { staffChangeNotice } from '@/lib/staff-change-notice';
import { candidateLabels, coverCandidates, gapPosition } from '@/lib/rota-cover';
import { CoverChooser } from '@/components/cover-chooser';
import { CoverBoard, type CoverGap } from '@/components/cover-board';
import { rotaStartDay } from '@/lib/rota-day';
import { addShift, changeShift, confirmProvider, linkName, notifySchool, resolveClash, saveContactAndNotify } from './actions';

export const metadata = { title: 'Rota' };

type Person = { id: string; first_name: string; last_name: string };
type Cover = { id: string; shift_date: string; starts_at: string; ends_at: string; label: string; site_name: string; reason: 'open' | 'on_leave' };
type Kind = 'wraparound' | 'schools';
type Unlinked = { name: string; shifts: number; upcoming: number; first_day: string; last_day: string; sites: string };
type State = 'open' | 'on' | 'leave' | 'asked' | 'unmatched' | 'provider';
type View = 'school' | 'session' | 'week';

const KIND_LABEL: Record<Kind, string> = { wraparound: 'Wraparound', schools: 'Schools' };
const BAND_ICON: Record<Band, typeof Sun> = { breakfast: Sun, school_am: School, lunch: Utensils, school_pm: School, after: Shapes, late: Moon };
const VIEWS: { key: View; label: string }[] = [
  { key: 'school', label: 'By school' },
  { key: 'session', label: 'By session' },
  { key: 'week', label: 'Week' },
];

const utc = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const shortDay = (day: string) => utc(day, { weekday: 'short', day: 'numeric' });
const longDay = (day: string) => utc(day, { weekday: 'long', day: 'numeric', month: 'long' });
const span = (s: Pick<Shift, 'starts_at' | 'ends_at'>) => `${timeText(s.starts_at)}–${timeText(s.ends_at)}`;

/** Shifts that share a time become one row, so the time is shown once. */
function byTime(list: Shift[]) {
  const rows = new Map<string, Shift[]>();
  for (const s of list) rows.set(span(s), [...(rows.get(span(s)) ?? []), s]);
  return [...rows.entries()].sort(([a], [b]) => a.localeCompare(b));
}

const COVER_GROUPS = (['here', 'working', 'free'] as const).map((key) => ({ key, label: candidateLabels[key] }));

export default async function RotaPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);
  const requested = param(query.week);
  // From 6pm the rota opens on the next day; Friday evening and weekends open on Monday.
  const startDay = rotaStartDay();
  const week = isMonday(requested) ? requested : mondayOf(new Date(`${startDay}T12:00:00Z`));
  const weekEnd = addWeeks(week, 1);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const fortnight = addWeeks(today, 2);

  const [shiftsResult, sitesResult, peopleResult, coverResult, unlinkedResult, pendingResult] = await Promise.all([
    supabase.from('shifts').select('*').eq('org_id', club.id).eq('status', 'planned')
      .gte('shift_date', week).lt('shift_date', weekEnd).order('shift_date').order('starts_at').order('label').limit(3000),
    supabase.from('sites').select('id, name, kind').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('people').select('id, first_name, last_name').eq('org_id', club.id).eq('status', 'active')
      .order('first_name').order('last_name'),
    supabase.from('rota_cover').select('id, shift_date, starts_at, ends_at, label, site_name, reason').eq('org_id', club.id)
      .gte('shift_date', today < week ? today : week).lt('shift_date', fortnight > weekEnd ? fortnight : weekEnd).order('shift_date').order('starts_at'),
    supabase.from('rota_unlinked').select('name, shifts, upcoming, first_day, last_day, sites').eq('org_id', club.id)
      .order('shifts', { ascending: false }).order('name'),
    supabase.from('rota_leave_pending').select('id').eq('org_id', club.id).gte('shift_date', week).lt('shift_date', weekEnd),
  ]);
  // After a swap: the shift the school could be told about (see notifySchool).
  const notifyId = param(query.notify);
  const canSetContact = role === 'owner' || role === 'hr_manager';
  const toNotify = notifyId && /^[0-9a-f-]{36}$/i.test(notifyId) ? await staffChangeNotice(supabase, notifyId) : null;
  const unlinked = (unlinkedResult.data ?? []) as Unlinked[];
  // Shifts whose person has asked for leave that day and is waiting for a decision.
  const leaveAsked = new Set(((pendingResult.data ?? []) as { id: string }[]).map((r) => r.id));
  const allShifts = (shiftsResult.data ?? []) as Shift[];
  const sites = (sitesResult.data ?? []) as Pick<Site, 'id' | 'name' | 'kind'>[];
  const people = (peopleResult.data ?? []) as Person[];
  // Each unmatched rota name against the staff list: who it looks like, or that nobody has that name yet.
  const unlinkedMatches = unlinked.map((u) => ({ u, match: matchRotaName(u.name, people) }));
  const noProfile = unlinkedMatches.filter((m) => m.match.kind === 'none').length;
  const coverAll = (coverResult.data ?? []) as Cover[];
  const cover = coverAll.filter((c) => c.shift_date >= today && c.shift_date < fortnight);
  const siteById = new Map(sites.map((s) => [s.id, s]));
  const personName = new Map(people.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  const nameOf = (id: string) => personName.get(id) ?? 'Former staff';
  // "Gillian R." in the grid; two people who would shorten to the same thing keep their full names.
  const shortCount = new Map<string, number>();
  for (const p of people) {
    const short = `${p.first_name} ${p.last_name.slice(0, 1)}.`;
    shortCount.set(short, (shortCount.get(short) ?? 0) + 1);
  }
  const shortName = (id: string) => {
    const p = people.find((x) => x.id === id);
    if (!p) return 'Former staff';
    const short = `${p.first_name} ${p.last_name.slice(0, 1)}.`;
    return shortCount.get(short) === 1 ? short : `${p.first_name} ${p.last_name}`;
  };
  const onLeave = new Set(coverAll.filter((c) => c.reason === 'on_leave').map((c) => c.id));
  const bandOf = (s: Shift) => sessionBand(s.label, s.starts_at);
  // Wraparound or schools is decided per shift: school-day sessions at a wraparound site are schools.
  const kindOf = (s: Shift): Kind => shiftStream(siteById.get(s.site_id)?.kind === 'wraparound', bandOf(s));

  // What is being looked at: all of it comes from the address, so links and Back work.
  const tab = (['today', 'cover', 'link', 'clashes', 'add'] as const).find((t) => t === param(query.tab)) ?? 'rota';
  // Double-bookings from the imported rota (only worked out on the To link and Double-booked tabs).
  let clashes: ReturnType<typeof findClashes> = [];
  if (tab === 'link' || tab === 'clashes') {
    const cols = 'id, shift_date, starts_at, ends_at, label, site_id, person_id, provider';
    const { data: namedRows } = await supabase.from('shifts').select(cols).eq('org_id', club.id).eq('status', 'planned')
      .is('person_id', null).not('provider', 'is', null).eq('provider_confirmed', false).gte('shift_date', today).limit(2000);
    const named = (namedRows ?? []) as ClashShift[];
    const dates = [...new Set(named.map((n) => n.shift_date))];
    const { data: staffedRows } = dates.length
      ? await supabase.from('shifts').select(cols).eq('org_id', club.id).eq('status', 'planned')
          .not('person_id', 'is', null).in('shift_date', dates).limit(5000)
      : { data: [] };
    clashes = findClashes(named, (staffedRows ?? []) as ClashShift[], people);
  }
  const view = VIEWS.find((v) => v.key === param(query.view))?.key ?? 'school';
  const kind = (['wraparound', 'schools'] as const).find((k) => k === param(query.kind));
  const siteParam = sites.some((s) => s.id === param(query.site)) ? param(query.site) : undefined;
  const band = BANDS.find((b) => b === param(query.band));
  const q = (param(query.q) ?? '').trim().slice(0, 60);
  const needle = q.toLowerCase();

  const shifts = allShifts.filter((s) =>
    (!kind || kindOf(s) === kind)
    && (!siteParam || s.site_id === siteParam)
    && (!band || bandOf(s) === band)
    && (!needle || [s.person_id ? nameOf(s.person_id) : s.provider ?? 'needs cover', siteById.get(s.site_id)?.name ?? '', s.label]
      .some((text) => text.toLowerCase().includes(needle))));

  // Monday to Friday always; Saturday and Sunday only when something is on.
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${week}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  }).filter((d, i) => i < 5 || allShifts.some((s) => s.shift_date === d));
  const dayParam = param(query.day);
  const day = days.find((d) => d === dayParam) ?? days.find((d) => d === startDay) ?? days.find((d) => d === today) ?? week;
  const isOpen = (s: Shift) => !s.person_id && !s.provider;
  const needsCover = (s: Shift) => isOpen(s) || onLeave.has(s.id);
  // One state per shift, shown by colour: green working, orange absence requested, red needs cover.
  const stateOf = (s: Shift): State => (isOpen(s) ? 'open' : onLeave.has(s.id) ? 'leave' : !s.person_id ? (s.provider_confirmed ? 'provider' : 'unmatched')
    : leaveAsked.has(s.id) ? 'asked' : 'on');
  // Shorter wording for the compact grid.
  const GRID_NOTE: Record<State, string> = { open: '', on: '', leave: 'on leave', asked: 'absence requested', unmatched: 'to match', provider: 'provider' };
  const STATE_NOTE: Record<State, string> = {
    open: '', on: '', leave: 'On leave · needs cover', asked: 'Absence requested', unmatched: 'Not matched · review', provider: 'Outside provider',
  };
  const filterCount = [siteParam, band, q].filter(Boolean).length;
  const dayShifts = shifts.filter((s) => s.shift_date === day);
  const dayGaps = (d: string) => shifts.filter((s) => s.shift_date === d && needsCover(s)).length;
  const dayOpen = dayShifts.filter(needsCover).length;
  const editing = allShifts.find((s) => s.id === param(query.edit));
  const editGap = editing ? needsCover(editing) : false;
  const editGapAt = gapPosition(allShifts.filter(needsCover), editing?.id ?? '');
  const candidates = editing ? coverCandidates(editing, allShifts, people, onLeave) : [];
  const coverOptions = editing ? candidates.map((c) => {
    const theirs = allShifts.filter((s) => s.person_id === c.person.id && s.shift_date === editing.shift_date);
    return {
      id: c.person.id,
      name: `${c.person.first_name} ${c.person.last_name}`,
      group: c.tag,
      detail: theirs.length ? theirs.map((s) => `${siteById.get(s.site_id)?.name ?? ''} ${span(s)}`).join(', ') : 'Free all day',
    };
  }) : [];
  const coverOthers = people.filter((p) => p.id !== editing?.person_id && !coverOptions.some((o) => o.id === p.id))
    .map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}` }));
  // The cover board: every gap this week, by school, each with who's free for it.
  const showBoard = Boolean(editing && editGap && param(query.full) !== '1');
  const detailFor = (personId: string, date: string) => {
    const theirs = allShifts.filter((s) => s.person_id === personId && s.shift_date === date);
    return theirs.length ? theirs.map((s) => `${siteById.get(s.site_id)?.name ?? ''} ${span(s)}`).join(', ') : 'Free all day';
  };
  const boardGaps: CoverGap[] = showBoard
    ? gapPosition(allShifts.filter(needsCover), '').sorted.map((g) => ({
        id: g.id,
        dayLabel: utc(g.shift_date, { weekday: 'short', day: 'numeric', month: 'short' }),
        span: span(g),
        label: g.label,
        site: siteById.get(g.site_id)?.name ?? 'Site',
        leave: g.person_id ? nameOf(g.person_id) : undefined,
        starts: timeText(g.starts_at),
        ends: timeText(g.ends_at),
        note: g.note ?? undefined,
        options: coverCandidates(g, allShifts, people, onLeave).map((c) => [c.person.id, c.tag, detailFor(c.person.id, g.shift_date)] as [string, string, string]),
      }))
    : [];
  const boardPeople = Object.fromEntries(people.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  const draftCount = allShifts.filter((s) => s.is_draft).length;
  // Today's alerts, and the next day that has a gap, for the Today tab.
  const todayCover = cover.filter((c) => c.shift_date === today);
  const nextGapDay = cover.find((c) => c.shift_date > today)?.shift_date;
  const alertDays = [{ date: today, title: 'Today', list: todayCover }]
    .concat(nextGapDay ? [{ date: nextGapDay, title: 'Next gap', list: cover.filter((c) => c.shift_date === nextGapDay) }] : []);

  const state: Record<string, string | undefined> = {
    week, day, view: view === 'school' ? undefined : view, kind, site: siteParam, band, q: q || undefined,
  };
  const href = (changes: Record<string, string | undefined> = {}) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...state, ...changes })) if (value) search.set(key, value);
    return `?${search}`;
  };
  // Every cover alert opens the cover pop-up on the earliest gap it counts.
  const coverHref = (list: Shift[]) => {
    const g = gapPosition(list, '').first;
    return g ? `${href({ tab: undefined, day: g.shift_date, edit: g.id })}#edit` : href();
  };
  const CoverAlert = ({ list, text, small }: { list: Shift[]; text: string; small?: boolean }) => (
    <Link className="rb-alert is-link" href={coverHref(list)} scroll={false} title="Open the first one to cover">
      <AlertTriangle size={small ? 12 : 13} aria-hidden="true" /> {text}
    </Link>
  );
  const keep = Object.fromEntries(Object.entries({ week, day, view: state.view, kind }).filter(([, v]) => v)) as Record<string, string>;

  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      {Object.entries({ ...keep, site: siteParam, band }).map(([name, value]) => value && <input key={name} type="hidden" name={name} value={value} />)}
    </>
  );

  /** One person on a shift (or a red "Needs cover"): tap to change it. */
  const chip = (s: Shift) => {
    const detail = sessionDetail(s.label, bandOf(s));
    return (
      <Link key={s.id} href={`${href({ edit: s.id })}#edit`} scroll={false} title={s.note ?? undefined}
        className={`rb-chip is-${stateOf(s)}${s.is_draft ? ' is-draft' : ''}`}>
        <strong>{isOpen(s) ? <><AlertTriangle size={13} aria-hidden="true" /> Needs cover</> : s.person_id ? nameOf(s.person_id) : s.provider}</strong>
        {(detail || STATE_NOTE[stateOf(s)]) && <small>{[STATE_NOTE[stateOf(s)], detail].filter(Boolean).join(' · ')}</small>}
        <span className="visually-hidden">, {span(s)}. Change</span>
      </Link>
    );
  };
  /** The kinds of shift in a list (wraparound, schools), for naming a session. */
  const streamsIn = (list: Shift[]) => [...new Set(list.map(kindOf))];
  const daySites = sites.filter((site) => dayShifts.some((s) => s.site_id === site.id));
  const dayBands = BANDS.filter((b) => dayShifts.some((s) => bandOf(s) === b));
  // The week grid, one per site: a row for each session (time and name), a column for each day.
  const grids = sites
    .map((site) => {
      const own = shifts.filter((s) => s.site_id === site.id);
      const rows = [...new Map(own.map((s) => [`${s.starts_at}|${s.ends_at}|${s.label}`, s])).values()]
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.ends_at.localeCompare(b.ends_at) || a.label.localeCompare(b.label));
      return { site, own, rows, open: own.filter(isOpen).length };
    })
    .filter((g) => g.own.length > 0);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="rota" root>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {toNotify && (
        <section className="rota-notify" aria-labelledby="rota-notify-title">
          <span className="rota-notify-icon"><Mail size={18} aria-hidden="true" /></span>
          <div>
            <h2 id="rota-notify-title">Do you want to email the school?</h2>
            {!toNotify.contact_email ? (
              <p>
                <strong>{toNotify.person_name}</strong> is now on {toNotify.site_name}. No school email address is saved for
                {' '}<strong>{toNotify.site_name}</strong> yet{canSetContact ? ': add it and the email goes straight away.' : '. HR or the owner can add one under Rota, Schools.'}
              </p>
            ) : !toNotify.dbs_ready ? (
              <p>
                <strong>{toNotify.person_name}</strong>’s DBS isn’t verified with a number and date on their record,
                so their details can’t be emailed to {toNotify.site_name} yet.
              </p>
            ) : (
              <p>
                <strong>{toNotify.site_name}</strong> ({toNotify.contact_name ? `${toNotify.contact_name}, ` : ''}{toNotify.contact_email}) will
                be told that <strong>{toNotify.person_name}</strong> is working {utc(toNotify.shift_date, { weekday: 'short', day: 'numeric', month: 'short' })},{' '}
                {timeText(toNotify.starts_at)}–{timeText(toNotify.ends_at)}, with their DBS number, issue date and that it’s verified.
                {toNotify.last_sent_at && ' The school has already been emailed about them for this session.'}
              </p>
            )}
            {!toNotify.contact_email && canSetContact && (
              <details className="rota-notify-add">
                <summary className="button accent small">Yes, add the address and email</summary>
                <form action={saveContactAndNotify}>
                  {hidden}
                  <input type="hidden" name="shift_id" value={toNotify.shift_id} />
                  <input type="hidden" name="site_id" value={toNotify.site_id} />
                  <input name="staff_contact_name" maxLength={120} placeholder="Name, e.g. School office" aria-label="Contact name" />
                  <input name="staff_contact_email" type="email" required maxLength={254} placeholder="School email address" aria-label="School email address" />
                  <button className="button accent small" type="submit">Save and email</button>
                </form>
              </details>
            )}
          </div>
          <div className="rota-notify-actions">
            {toNotify.contact_email && toNotify.dbs_ready && (
              <form action={notifySchool}>
                {hidden}
                <input type="hidden" name="shift_id" value={toNotify.shift_id} />
                <button className="button accent small" type="submit">Yes, email the school</button>
              </form>
            )}
            {toNotify.contact_email && !toNotify.dbs_ready && canSetContact && (
              <Link className="button accent small" href={`/${club.slug}/people/${toNotify.person_id}?tab=checks`}>Yes, check their DBS</Link>
            )}
            <Link className="button secondary small" href={href()} scroll={false}>No, don’t email</Link>
          </div>
        </section>
      )}

      <section className="rb-board">
        <header className="rb-top">
          <h1>Staff rota</h1>
          <div className="rb-weeknav">
            <Link href={href({ week: addWeeks(week, -1), day: undefined })} aria-label="Previous week"><ChevronLeft size={18} aria-hidden="true" /></Link>
            <Link href={href({ week: mondayOf(new Date(`${startDay}T12:00:00Z`)), day: undefined })} title="Back to this week">
              <CalendarDays size={15} aria-hidden="true" /> w/c {formatDate(week)}
            </Link>
            <Link href={href({ week: addWeeks(week, 1), day: undefined })} aria-label="Next week"><ChevronRight size={18} aria-hidden="true" /></Link>
          </div>
          <nav className="rb-tabs" aria-label="Rota sections">
            <Link href={href()} aria-current={tab === 'rota' ? 'page' : undefined}>Rota</Link>
            <Link href={href({ tab: 'today' })} aria-current={tab === 'today' ? 'page' : undefined}>
              <BellRing size={15} aria-hidden="true" /> Today{todayCover.length > 0 && <span>{todayCover.length}</span>}
            </Link>
            <Link href={href({ tab: 'cover' })} aria-current={tab === 'cover' ? 'page' : undefined}>
              Cover{cover.length > 0 && <span>{cover.length}</span>}
            </Link>
            <Link href={href({ tab: 'link' })} aria-current={tab === 'link' ? 'page' : undefined}>
              <Link2 size={15} aria-hidden="true" /> To link{unlinked.length > 0 && <span>{unlinked.length}</span>}
            </Link>
            <Link href={href({ tab: 'clashes' })} aria-current={tab === 'clashes' ? 'page' : undefined}>
              <AlertTriangle size={15} aria-hidden="true" /> Double-booked{clashes.length > 0 && <span>{clashes.length}</span>}
            </Link>
            <Link href={href({ tab: 'add' })} aria-current={tab === 'add' ? 'page' : undefined}><Plus size={15} aria-hidden="true" /> Add</Link>
            <Link href={`/${club.slug}/rota/term`}><CopyPlus size={15} aria-hidden="true" /> New term</Link>
            <Link href={`/${club.slug}/rota/sessions`}><Settings2 size={15} aria-hidden="true" /> Sessions</Link>
            <Link href={`/${club.slug}/rota/schools`}><Mail size={15} aria-hidden="true" /> Schools</Link>
            {finance && <Link href={`/${club.slug}/payroll`}><Wallet size={15} aria-hidden="true" /> Payroll</Link>}
          </nav>
        </header>

        {tab === 'rota' && (
          <div className="rb-controls">
            <div className="rb-kinds">
              <Link href={href({ kind: undefined, site: undefined })} scroll={false} aria-current={!kind ? 'true' : undefined}>All</Link>
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                <Link key={k} href={href({ kind: k, site: undefined })} scroll={false} aria-current={kind === k ? 'true' : undefined}>{KIND_LABEL[k]}</Link>
              ))}
              <span className="rb-views">
                {VIEWS.map((v) => (
                  <Link key={v.key} href={href({ view: v.key === 'school' ? undefined : v.key })} scroll={false} aria-current={view === v.key ? 'true' : undefined}>{v.label}</Link>
                ))}
              </span>
            </div>
            <div className="rb-filters-wide">
              <RotaFilters keep={keep} site={siteParam ?? ''} band={band ?? ''} q={q}
              sites={sites.filter((site) => !kind || allShifts.some((s) => s.site_id === site.id && kindOf(s) === kind)).map((s) => ({ value: s.id, label: s.name }))}
              bands={BANDS.map((b) => ({ value: b, label: bandLabel(b, kind ? [kind] : ['wraparound', 'schools']) }))} />
            </div>
            <details className="rb-filters-phone" open={filterCount > 0}>
              <summary><SlidersHorizontal size={15} aria-hidden="true" /> Search and filters{filterCount > 0 && <span>{filterCount}</span>}</summary>
              <RotaFilters keep={keep} site={siteParam ?? ''} band={band ?? ''} q={q}
              sites={sites.filter((site) => !kind || allShifts.some((s) => s.site_id === site.id && kindOf(s) === kind)).map((s) => ({ value: s.id, label: s.name }))}
              bands={BANDS.map((b) => ({ value: b, label: bandLabel(b, kind ? [kind] : ['wraparound', 'schools']) }))} />
            </details>
          </div>
        )}
      </section>

      {draftCount > 0 && tab === 'rota' && (
        <p className="callout warn spaced">
          <strong>Draft.</strong> {draftCount} shift{draftCount === 1 ? '' : 's'} this week {draftCount === 1 ? 'is' : 'are'} not published yet (dashed outline), so staff can’t see {draftCount === 1 ? 'it' : 'them'}.{' '}
          <Link href={`/${club.slug}/rota/term`}>Check and publish</Link>
        </p>
      )}

      {tab === 'rota' && editing && (
        <div className="rb-modal" id="edit">
          <Link className="rb-modal-back" href={href()} scroll={false} aria-label="Close" />
          {showBoard ? (
          <section role="dialog" aria-label="Shifts that need cover" className="is-gap is-board">
            <header>
              <div>
                <span className="cc-flag"><AlertTriangle size={13} aria-hidden="true" /> Needs cover</span>
                <h2>This week, by school</h2>
              </div>
              <Link className="rota-edit-close" href={href()} scroll={false} aria-label="Close"><X size={18} aria-hidden="true" /></Link>
            </header>
            <CoverBoard action={changeShift} people={boardPeople} groups={COVER_GROUPS} gaps={boardGaps} focus={editing.id}
              hiddenFields={Object.fromEntries(Object.entries({ club: club.slug, ...keep, site: siteParam, band }).filter(([, v]) => v)) as Record<string, string>}
              fullHrefs={Object.fromEntries(boardGaps.map((g) => [g.id, `${href({ day: allShifts.find((s) => s.id === g.id)?.shift_date, edit: g.id, full: '1' })}#edit`]))} />
          </section>
          ) : (
          <section role="dialog" aria-label={editGap ? 'Cover this shift' : 'Change this shift'} className={editGap ? 'is-gap' : undefined}>
            <header>
              <div>
                {editGap && <span className="cc-flag"><AlertTriangle size={13} aria-hidden="true" /> Needs cover</span>}
                <h2>{editGap ? `${utc(editing.shift_date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${span(editing)}` : editing.person_id ? nameOf(editing.person_id) : editing.provider ?? 'Needs cover'}</h2>
                <p><strong>{siteById.get(editing.site_id)?.name ?? 'Site'}</strong> · {editing.label} · {KIND_LABEL[kindOf(editing)]}</p>
                {!editGap && <p>{utc(editing.shift_date, { weekday: 'short', day: 'numeric', month: 'short' })} · {span(editing)}</p>}
                {editGap && editing.person_id && <p>{nameOf(editing.person_id)} is on leave</p>}
              </div>
              <Link className="rota-edit-close" href={href()} scroll={false} aria-label="Close"><X size={18} aria-hidden="true" /></Link>
            </header>
            {editGap && editGapAt.index >= 0 && (
              <nav className="cv-step" aria-label="Shifts to cover this week">
                {editGapAt.prev
                  ? <Link href={`${href({ day: editGapAt.prev.shift_date, edit: editGapAt.prev.id })}#edit`} scroll={false} aria-label="Previous one to cover"><ChevronLeft size={18} aria-hidden="true" /></Link>
                  : <span aria-hidden="true"><ChevronLeft size={18} /></span>}
                <strong><AlertTriangle size={14} aria-hidden="true" /> {editGapAt.index + 1} of {editGapAt.total} to cover this week</strong>
                {editGapAt.next
                  ? <Link href={`${href({ day: editGapAt.next.shift_date, edit: editGapAt.next.id })}#edit`} scroll={false} aria-label="Next one to cover"><ChevronRight size={18} aria-hidden="true" /></Link>
                  : <span aria-hidden="true"><ChevronRight size={18} /></span>}
              </nav>
            )}
            <form action={changeShift}>
              {hidden}
              <input type="hidden" name="shift_id" value={editing.id} />
              {editGap ? (
                <CoverChooser options={coverOptions} others={coverOthers} groups={COVER_GROUPS}
                  shift={`${utc(editing.shift_date, { weekday: 'short', day: 'numeric', month: 'short' })}, ${span(editing)} at ${siteById.get(editing.site_id)?.name ?? 'this school'}`}>
                  <details className="rb-more cc-options">
                    <summary>More options: every week, times, move from another shift <ChevronDown size={16} aria-hidden="true" /></summary>
                    <div className="cc-options-body">
                      <fieldset className="rota-scope">
                        <legend>Apply to</legend>
                        <label><input type="radio" name="scope" value="one" defaultChecked /> <span><strong>Just this session</strong><small>{longDay(editing.shift_date)}</small></span></label>
                        <label><input type="radio" name="scope" value="future" /> <span><strong>All future sessions</strong><small>Every {utc(editing.shift_date, { weekday: 'long' })} from this one on</small></span></label>
                      </fieldset>
                      <label className="rb-switch">
                        <input type="checkbox" name="move" value="yes" role="switch" />
                        <span className="rb-switch-track" aria-hidden="true" />
                        <span>
                          <strong>Move them here if they’re already booked</strong>
                          <small>Their other shift at the same time is left empty and shows as needing cover.</small>
                        </span>
                      </label>
                      <div className="rb-more-fields">
                        <Field label="Starts"><input name="starts_at" type="time" defaultValue={timeText(editing.starts_at)} required /></Field>
                        <Field label="Ends"><input name="ends_at" type="time" defaultValue={timeText(editing.ends_at)} required /></Field>
                        <Field label="Session"><input name="label" maxLength={80} defaultValue={editing.label} required /></Field>
                        <Field label="Note (optional)"><input name="note" maxLength={500} defaultValue={editing.note ?? ''} /></Field>
                      </div>
                    </div>
                  </details>
                </CoverChooser>
              ) : (
                <>
              <Field label={editing.person_id ? 'Move or swap to' : editing.provider ? 'Give to a member of staff instead' : 'Who covers it'}>
                <select name="person_id" defaultValue={editing.person_id ?? ''}>
                  <option value="">{editing.provider ? `${editing.provider} (${editing.provider_confirmed ? 'outside provider' : 'not matched to staff yet'})` : 'Needs cover (nobody yet)'}</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                </select>
              </Field>
              <label className="rb-switch">
                <input type="checkbox" name="move" value="yes" role="switch" />
                <span className="rb-switch-track" aria-hidden="true" />
                <span>
                  <strong>Move them here if they’re already booked</strong>
                  <small>Their other shift at the same time is left empty and shows as needing cover.</small>
                </span>
              </label>
              <details className="rb-more">
                <summary>Times, session and note <ChevronDown size={16} aria-hidden="true" /></summary>
                <div className="rb-more-fields">
                  <Field label="Starts"><input name="starts_at" type="time" defaultValue={timeText(editing.starts_at)} required /></Field>
                  <Field label="Ends"><input name="ends_at" type="time" defaultValue={timeText(editing.ends_at)} required /></Field>
                  <Field label="Session"><input name="label" maxLength={80} defaultValue={editing.label} required /></Field>
                  <Field label="Note (optional)"><input name="note" maxLength={500} defaultValue={editing.note ?? ''} /></Field>
                </div>
              </details>
              <fieldset className="rota-scope">
                <legend>Apply to</legend>
                <label><input type="radio" name="scope" value="one" defaultChecked /> <span><strong>Just this session</strong><small>{longDay(editing.shift_date)}</small></span></label>
                <label><input type="radio" name="scope" value="future" /> <span><strong>All future sessions</strong><small>Every {utc(editing.shift_date, { weekday: 'long' })} from this one on</small></span></label>
              </fieldset>
                </>
              )}
              <div className="rb-modal-actions">
                {!editGap && <button className="button accent" type="submit" name="intent" value="save">Save</button>}
                {editing.person_id ? (
                  <>
                    <button className="button secondary" type="submit" name="intent" value="open"><UserMinus size={16} aria-hidden="true" /> Take off, needs cover</button>
                    <button className="button secondary" type="submit" name="intent" value="remove"><UserMinus size={16} aria-hidden="true" /> Take off, no cover needed</button>
                  </>
                ) : (
                  <button className="button secondary" type="submit" name="intent" value="remove">Delete shift</button>
                )}
              </div>
              {editing.person_id && (
                <p className="small muted">
                  <strong>Needs cover</strong> leaves the session red until someone is put on it. <strong>No cover needed</strong> takes
                  them off and the session goes from the rota, so it isn’t flagged or paid.
                </p>
              )}
              {editing.person_id && (
                <p className="small muted">
                  <Link href={href({ view: 'week', q: nameOf(editing.person_id), kind: undefined, site: undefined, band: undefined })}>See {personName.get(editing.person_id)?.split(' ')[0] ?? 'their'}’s week</Link>
                  {' '}· A person can’t be on two shifts at once: the hub stops the change and says which day clashes.
                </p>
              )}
            </form>
          </section>
          )}
        </div>
      )}

      {tab === 'rota' && view !== 'week' && (
        <>
          {/* Stays at the top while the page scrolls, so it's always clear which day is showing. */}
          <div className="rb-dayhead">
            <h2>{longDay(day)}</h2>
            {day === today && <span className="rb-today">Today</span>}
            <span>{dayShifts.length} shift{dayShifts.length === 1 ? '' : 's'}</span>
            {dayOpen > 0 && <CoverAlert list={dayShifts.filter(needsCover)} text={`${dayOpen} need${dayOpen === 1 ? 's' : ''} cover`} />}
            <nav className="rb-dayjump" aria-label="Change day">
              {days.map((d) => (
                <Link key={d} href={href({ day: d })} scroll={false} aria-current={d === day ? 'date' : undefined}
                  className={d === today ? 'is-today' : undefined} title={longDay(d)}>
                  {utc(d, { weekday: 'short' })}
                  {dayGaps(d) > 0 && <span>{dayGaps(d)}</span>}
                </Link>
              ))}
            </nav>
          </div>
          {dayShifts.length === 0 && (
            <p className="empty">
              Nothing on the rota{q || kind || siteParam || band ? ' for these filters' : ''} on {longDay(day)}.{' '}
              <Link href={href({ tab: 'add' })}>Add a shift</Link>
            </p>
          )}
        </>
      )}

      {/* Tablet and desktop: the whole day as one grid, schools down the side and sessions across. */}
      {tab === 'rota' && view === 'school' && daySites.length > 0 && (
        <div className="rg-card">
          <table className="rg">
            <thead>
              <tr>
                <th scope="col">School</th>
                {dayBands.map((b) => {
                  const Icon = BAND_ICON[b];
                  return <th key={b} scope="col" className={`is-${b}`}><Icon size={14} aria-hidden="true" /> {bandLabel(b, streamsIn(dayShifts.filter((s) => bandOf(s) === b)))}</th>;
                })}
              </tr>
            </thead>
            <tbody>
              {daySites.map((site) => {
                const own = dayShifts.filter((s) => s.site_id === site.id);
                const open = own.filter(needsCover).length;
                const review = own.filter((s) => stateOf(s) === 'unmatched').length;
                const peopleOn = new Set(own.map((s) => s.person_id).filter(Boolean)).size;
                const minutes = own.reduce((n, s) => n + minutesBetween(s.starts_at, s.ends_at) - s.break_minutes, 0);
                const kinds = (Object.keys(KIND_LABEL) as Kind[]).filter((k) => own.some((s) => kindOf(s) === k)).map((k) => KIND_LABEL[k]).join(' + ');
                return (
                  <tr key={site.id}>
                    {/* The setting's card: who and how much today, what needs attention, and quick ways in. */}
                    <th scope="row" className="rg-site">
                      <strong>{site.name}</strong>
                      <small>{kinds}</small>
                      <span className="rg-site-figures">
                        <span><b>{peopleOn}</b> staff</span>
                        <span><b>{own.length}</b> shifts</span>
                        <span><b>{durationText(minutes)}</b></span>
                      </span>
                      <span className="rg-site-status">
                        {open > 0
                          ? <CoverAlert small list={own.filter(needsCover)} text={`${open} to cover`} />
                          : <span className="rg-ok"><CircleCheck size={13} aria-hidden="true" /> Covered</span>}
                        {review > 0 && <Link className="rg-review" href={href({ tab: 'link' })}>{review} to match</Link>}
                      </span>
                      <span className="rg-site-actions">
                        <Link href={href({ tab: 'add', site: site.id })}><Plus size={13} aria-hidden="true" /> Add</Link>
                        <Link href={href({ view: 'week', site: site.id })}><CalendarDays size={13} aria-hidden="true" /> Week</Link>
                      </span>
                    </th>
                    {dayBands.map((b) => (
                      <td key={b} className={`is-${b}`}>
                        {byTime(own.filter((s) => bandOf(s) === b)).map(([time, list]) => {
                          // A detail everyone in the slot shares (say "Curriculum PE") is said once, beside the time.
                          const details = list.map((s) => sessionDetail(s.label, b));
                          const shared = details[0] && details.every((d) => d === details[0]) ? details[0] : '';
                          return (
                            <div key={time} className="rg-slot">
                              <span className="rg-time">{time}{shared && <em> · {shared}</em>}<i>{list.length}</i></span>
                              <div className="rg-names">
                                {list.map((s, n) => {
                                  const state = stateOf(s);
                                  const note = [GRID_NOTE[state], shared ? '' : details[n]].filter(Boolean).join(' · ');
                                  const full = state === 'open' ? 'Needs cover' : s.person_id ? nameOf(s.person_id) : s.provider ?? '';
                                  return (
                                    <Link key={s.id} href={`${href({ edit: s.id })}#edit`} scroll={false}
                                      title={[full, note, s.note].filter(Boolean).join(' · ')}
                                      className={`rg-name is-${state}${s.is_draft ? ' is-draft' : ''}`}>
                                      {s.person_id && state !== 'open' ? shortName(s.person_id) : full}
                                      {note && <small>{note}</small>}
                                    </Link>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}


      {/* Phones and upright tablets: each setting as a run of the day. The time is the anchor on
          the left, a coloured rail ties a session's rows together, and names flow across. */}
      <div className="rb-stack">
      {tab === 'rota' && view === 'school' && daySites.map((site) => {
        const own = dayShifts.filter((s) => s.site_id === site.id);
        const open = own.filter(needsCover).length;
        const review = own.filter((s) => stateOf(s) === 'unmatched').length;
        const peopleOn = new Set(own.map((s) => s.person_id).filter(Boolean)).size;
        const minutes = own.reduce((n, s) => n + minutesBetween(s.starts_at, s.ends_at) - s.break_minutes, 0);
        return (
          <details key={site.id} className="tl-card" open>
            <summary>
              <span className="tl-title">
                <strong>{site.name}</strong>
                <small>{peopleOn} staff, {own.length} shift{own.length === 1 ? '' : 's'}, {durationText(minutes)}</small>
              </span>
              {open > 0
                ? <CoverAlert small list={own.filter(needsCover)} text={`${open} to cover`} />
                : <span className="tl-ok"><CircleCheck size={14} aria-hidden="true" /> Covered</span>}
              <ChevronDown className="rb-chevron" size={18} aria-hidden="true" />
            </summary>
            {BANDS.filter((b) => own.some((s) => bandOf(s) === b)).map((b) => {
              const inBand = own.filter((s) => bandOf(s) === b);
              const Icon = BAND_ICON[b];
              return (
                <section key={b} className={`rb-block tl-session is-${b}`}>
                  <header className="tl-row tl-head">
                    <span className="tl-time" />
                    <span className="tl-rail"><Icon size={13} aria-hidden="true" /></span>
                    <span className="tl-label">
                      <strong>{bandLabel(b, streamsIn(inBand))}</strong>
                      <small>{inBand[0] ? KIND_LABEL[kindOf(inBand[0])] : ''}</small>
                    </span>
                  </header>
                  {byTime(inBand).map(([time, list]) => (
                    <div key={time} className="tl-row">
                      <span className="tl-time"><b>{time.slice(0, 5)}</b><small>to {time.slice(6)}</small></span>
                      <span className="tl-rail" />
                      <div className="rb-people">{list.map(chip)}</div>
                    </div>
                  ))}
                </section>
              );
            })}
            <footer className="tl-foot">
              <Link href={href({ tab: 'add', site: site.id })}><Plus size={14} aria-hidden="true" /> Add a shift</Link>
              <Link href={href({ view: 'week', site: site.id })}><CalendarDays size={14} aria-hidden="true" /> See the week</Link>
              {review > 0 && <Link href={href({ tab: 'link' })}>{review} name{review === 1 ? '' : 's'} to match</Link>}
            </footer>
          </details>
        );
      })}
      </div>

      {/* By session: the same run-of-the-day language turned round, a card per session in its
          colour with each setting as a stretch of the rail. */}
      {tab === 'rota' && view === 'session' && dayBands.map((b) => {
        const inBand = dayShifts.filter((s) => bandOf(s) === b);
        const open = inBand.filter(needsCover).length;
        const inSites = sites.filter((site) => inBand.some((s) => s.site_id === site.id));
        const Icon = BAND_ICON[b];
        return (
          <details key={b} className={`tl-card tl-band rb-block is-${b}`} open>
            <summary>
              <span className="tl-badge"><Icon size={17} aria-hidden="true" /></span>
              <span className="tl-title">
                <strong>{bandLabel(b, streamsIn(inBand))}</strong>
                <small>{inSites.length} setting{inSites.length === 1 ? '' : 's'}, {inBand.length} shift{inBand.length === 1 ? '' : 's'}</small>
              </span>
              {open > 0
                ? <CoverAlert small list={inBand.filter(needsCover)} text={`${open} to cover`} />
                : <span className="tl-ok"><CircleCheck size={14} aria-hidden="true" /> Covered</span>}
              <ChevronDown className="rb-chevron" size={18} aria-hidden="true" />
            </summary>
            <div className="tl-sites">
            {inSites.map((site) => (
              <section key={site.id} className="tl-session">
                <header className="tl-row tl-head">
                  <span className="tl-time" />
                  <span className="tl-rail"><School size={13} aria-hidden="true" /></span>
                  <span className="tl-label"><strong>{site.name}</strong></span>
                </header>
                {byTime(inBand.filter((s) => s.site_id === site.id)).map(([time, list]) => (
                  <div key={time} className="tl-row">
                    <span className="tl-time"><b>{time.slice(0, 5)}</b><small>to {time.slice(6)}</small></span>
                    <span className="tl-rail" />
                    <div className="rb-people">{list.map(chip)}</div>
                  </div>
                ))}
              </section>
            ))}
            </div>
          </details>
        );
      })}

      {tab === 'rota' && view !== 'week' && dayShifts.length > 0 && (
        <p className="rb-key">
          <span className="rb-chip is-on"><strong>Working</strong></span>
          <span className="rb-chip is-asked"><strong>Absence requested</strong></span>
          <span className="rb-chip is-leave"><strong>On leave</strong></span>
          <span className="rb-chip is-open"><strong>Needs cover</strong></span>
          <span className="rb-chip is-unmatched"><strong>Not matched</strong></span>
        </p>
      )}

      {tab === 'rota' && view === 'week' && grids.length === 0 && (
        <p className="empty">Nothing on the rota this week{q || kind || siteParam || band ? ' for these filters' : ''}.</p>
      )}
      {tab === 'rota' && view === 'week' && grids.map((g) => (
        <section key={g.site.id} className="rota-grid-card">
          <header>
            <h2>{g.site.name}</h2>
            <span>{g.own.length} shifts</span>
            {g.open > 0 && <Link className="rota-open-count" href={coverHref(g.own.filter(isOpen))} scroll={false}><AlertTriangle size={13} aria-hidden="true" /> {g.open} need cover</Link>}
          </header>
          <div className="table-scroll">
            <table className="rota-grid">
              <thead>
                <tr>
                  <th scope="col">Session</th>
                  {days.map((d) => <th key={d} scope="col" className={d === today ? 'is-today' : undefined}>{shortDay(d)}</th>)}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((row) => (
                  <tr key={`${row.starts_at}${row.ends_at}${row.label}`}>
                    <th scope="row">
                      <strong>{span(row)}</strong>
                      <small>{row.label}</small>
                    </th>
                    {days.map((d) => (
                      <td key={d} className={d === today ? 'is-today' : undefined}>
                        {g.own.filter((s) => s.shift_date === d && s.starts_at === row.starts_at && s.ends_at === row.ends_at && s.label === row.label).map((s) => (
                          <Link key={s.id} href={`${href({ edit: s.id })}#edit`} scroll={false} title={s.note ?? undefined}
                            className={`rota-chip${isOpen(s) ? ' is-open' : onLeave.has(s.id) ? ' is-leave' : ''}${s.is_draft ? ' is-draft' : ''}`}>
                            {isOpen(s) ? <><AlertTriangle size={12} aria-hidden="true" /> Needs cover</> : s.person_id ? nameOf(s.person_id) : s.provider}
                            <span className="visually-hidden">, {longDay(d)}, {s.label}. Change</span>
                          </Link>
                        ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {tab === 'today' && alertDays.map(({ date, title, list }) => (
        <section key={date} className="rb-school rb-block">
          <header className="rb-band">
            <strong>{title} · {longDay(date)}</strong>
            {list.length > 0
              ? <span className="rb-alert"><AlertTriangle size={13} aria-hidden="true" /> {list.length} need{list.length === 1 ? 's' : ''} cover</span>
              : <span className="rb-band-kind"><CircleCheck size={14} aria-hidden="true" /> All covered</span>}
          </header>
          {list.length === 0 && <p className="empty">Nothing needs cover today. Every shift has someone on it and nobody on the rota is on leave.</p>}
          {[...new Set(list.map((c) => c.site_name))].map((siteName) => (
            <div key={siteName} className="rb-site">
              <h3>{siteName}</h3>
              {list.filter((c) => c.site_name === siteName).map((c) => (
                <div key={c.id} className="rb-row">
                  <span className="rb-time">{timeText(c.starts_at)}–{timeText(c.ends_at)}</span>
                  <div className="rb-people">
                    <Link className={`rb-chip ${c.reason === 'open' ? 'is-open' : 'is-leave'}`}
                      href={`?week=${mondayOf(new Date(`${date}T12:00:00Z`))}&day=${date}&edit=${c.id}#edit`}>
                      <strong>{c.reason === 'open' ? <><AlertTriangle size={13} aria-hidden="true" /> Needs cover</> : 'On leave'}</strong>
                      <small>{c.label} · tap to cover</small>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}

      {tab === 'link' && (
        <Panel title={unlinked.length ? `${unlinked.length} name${unlinked.length === 1 ? '' : 's'} not linked to staff` : 'Names to link'}
          description="Names typed on the rota that aren’t matched to a staff record yet. Until linked they show as “Not matched” and don’t reach payroll.">
          <ol className="rb-howto">
            <li>Check who each name is: the hub suggests a match.</li>
            <li>Press <strong>Link</strong>: every shift with that name goes to that person.</li>
            <li>Any that would put them in two places at once go to <strong>Double-booked</strong> for you to choose.</li>
            <li>Not staff (a company running a club)? Press <strong>Outside provider</strong>.</li>
          </ol>
          {clashes.length > 0 && (
            <p className="small panel-body"><AlertTriangle size={14} aria-hidden="true" /> <Link href={href({ tab: 'clashes' })}>{clashes.length} double-booking{clashes.length === 1 ? '' : 's'}</Link> to sort out.</p>
          )}
          {unlinked.length === 0 ? (
            <p className="empty">Every name on the rota is linked to a member of staff.</p>
          ) : (
            <>
              {noProfile > 0 && (
                <p className="small panel-body">
                  <b>{noProfile}</b> of these {noProfile === 1 ? 'name matches' : 'names match'} nobody on the staff list: add {noProfile === 1 ? 'the person' : 'them'} in People first,
                  or mark {noProfile === 1 ? 'it' : 'them'} as an outside provider.
                </p>
              )}
              <ul className="rb-link">
                {unlinkedMatches.map(({ u, match }) => (
                  <li key={u.name}>
                    <div className="rb-link-who">
                      <strong>“{u.name}”</strong>
                      <small>
                        {u.shifts} shift{u.shifts === 1 ? '' : 's'}{u.upcoming !== u.shifts ? ` (${u.upcoming} to come)` : ''} · {u.sites}
                      </small>
                      {match.kind === 'none' && <span className="rb-guess is-none">No staff profile with this name</span>}
                      {match.kind === 'several' && <span className="rb-guess is-maybe">Could be {match.people.map((p) => `${p.first_name} ${p.last_name}`).join(' or ')}</span>}
                      {(match.kind === 'exact' || match.kind === 'surname' || match.kind === 'first') && (
                        <span className="rb-guess is-good">Looks like {match.person.first_name} {match.person.last_name}</span>
                      )}
                    </div>
                    <form action={linkName}>
                      <input type="hidden" name="club" value={club.slug} />
                      <input type="hidden" name="name" value={u.name} />
                      <select name="person_id" defaultValue={'person' in match ? match.person.id : ''} required aria-label={`Who is ${u.name}?`}>
                        <option value="" disabled>Who is this?</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                      </select>
                      <button className="button accent small" type="submit">Link</button>
                      <span className="rb-link-more">
                        <Link href={href({ tab: undefined, view: 'week', week: mondayOf(new Date(`${u.upcoming ? today : u.last_day}T12:00:00Z`)), day: undefined, q: u.name, kind: undefined, site: undefined, band: undefined })}>See on the rota</Link>
                        <button className="rb-textbtn" type="submit" formAction={confirmProvider} formNoValidate>Not staff: outside provider</button>
                      </span>
                    </form>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="small muted panel-body">
            Only active staff are listed: add the person in People first if they’re missing. If linking would put someone on two shifts at once,
            those shifts are left as they are.
          </p>
        </Panel>
      )}

      {tab === 'clashes' && (
        <Panel title={clashes.length ? `${clashes.length} double-booking${clashes.length === 1 ? '' : 's'}` : 'Double-booked'}
          description="Someone’s name is on a session at the same time as another shift they already have. Choose where they really are.">
          {clashes.length === 0 ? (
            <p className="empty">Nobody is booked in two places at once.</p>
          ) : (
            <ul className="rb-clashes">
              {clashes.map((c) => {
                const there = siteById.get(c.existing.site_id)?.name ?? 'the other site';
                const here = siteById.get(c.named.site_id)?.name ?? 'this site';
                return (
                  <li key={c.named.id}>
                    <header><strong>{c.person.first_name} {c.person.last_name}</strong><span>{longDay(c.named.shift_date)}</span></header>
                    <form action={resolveClash}>
                      <input type="hidden" name="club" value={club.slug} />
                      <input type="hidden" name="named_id" value={c.named.id} />
                      <input type="hidden" name="existing_id" value={c.existing.id} />
                      <input type="hidden" name="person_id" value={c.person.id} />
                      <div className="rb-clash-pair">
                        <div>
                          <small>On the rota</small>
                          <strong>{there}</strong>
                          <span>{timeText(c.existing.starts_at)}–{timeText(c.existing.ends_at)} · {c.existing.label}</span>
                          <button className="button secondary small" type="submit" name="keep" value="there">They’re here</button>
                        </div>
                        <div>
                          <small>Also typed as “{c.named.provider}”</small>
                          <strong>{here}</strong>
                          <span>{timeText(c.named.starts_at)}–{timeText(c.named.ends_at)} · {c.named.label}</span>
                          <button className="button secondary small" type="submit" name="keep" value="here">They’re here</button>
                        </div>
                      </div>
                      <fieldset className="rb-clash-other">
                        <legend>The session they’re not at</legend>
                        <label><input type="radio" name="other" value="cover" defaultChecked /> Needs cover</label>
                        <label><input type="radio" name="other" value="delete" /> Delete it</label>
                      </fieldset>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      )}

      {tab === 'cover' && (
        <Panel title={cover.length ? `${cover.length} shift${cover.length === 1 ? '' : 's'} need cover` : 'Cover'}
          description="The next two weeks: open shifts, and shifts whose person is on approved leave.">
          {cover.length === 0 ? (
            <p className="empty">Everything is covered.</p>
          ) : (
            <div className="cv-days">
              {[...new Set(cover.map((c) => c.shift_date))].map((d) => {
                const list = cover.filter((c) => c.shift_date === d);
                return (
                  <section key={d} className={`cv-day${d === today ? ' is-today' : ''}`} aria-label={longDay(d)}>
                    <header>
                      <h3>{longDay(d)}</h3>
                      {d === today && <span className="rb-today">Today</span>}
                      <span className="cv-count">{list.length} to cover</span>
                    </header>
                    <ul>
                      {list.map((c) => (
                        <li key={c.id}>
                          <Link href={`?week=${mondayOf(new Date(`${c.shift_date}T12:00:00Z`))}&day=${c.shift_date}&edit=${c.id}#edit`}>
                            <span className="cv-time">{timeText(c.starts_at)}<small>{timeText(c.ends_at)}</small></span>
                            <span className="cv-what"><strong>{c.site_name}</strong><small>{c.label}</small></span>
                            <span className={`cv-tag ${c.reason === 'open' ? 'is-open' : 'is-leave'}`}>{c.reason === 'open' ? 'Needs cover' : 'On leave'}</span>
                            <ChevronRight size={16} aria-hidden="true" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === 'add' && sites.length === 0 && (
        <Panel title="Add a shift">
          <p className="empty">Add a <Link href={`/${club.slug}/sites`}>site</Link> first.</p>
        </Panel>
      )}
      {tab === 'add' && sites.length > 0 && (
        <Panel title="Add a shift" description="A one-off, or the same shift every week up to a date.">
          <form className="form panel-body" action={addShift}>
            {hidden}
            <div className="form-row">
              <Field label="Site">
                <select name="site_id" defaultValue={siteParam ?? undefined} required>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              </Field>
              <Field label="Session"><input name="label" maxLength={80} placeholder="After-school club" required /></Field>
            </div>
            <div className="form-row three">
              <Field label="Date"><input name="shift_date" type="date" defaultValue={day} required /></Field>
              <Field label="Starts"><input name="starts_at" type="time" required /></Field>
              <Field label="Ends"><input name="ends_at" type="time" required /></Field>
            </div>
            <div className="form-row">
              <Field label="Who">
                <select name="person_id" defaultValue="">
                  <option value="">Open (needs cover)</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                </select>
              </Field>
              <Field label="Unpaid break (minutes)"><input name="break_minutes" type="number" min={0} max={240} defaultValue={0} /></Field>
            </div>
            <div className="form-row">
              <Field label="Repeat every week until (optional)" hint="Leave empty for a one-off shift.">
                <input name="repeat_until" type="date" />
              </Field>
              <Field label="Outside provider (optional)" hint="A business that runs this session for you. Leave “Who” open. It won’t need cover or be paid.">
                <input name="provider" maxLength={80} placeholder="Bounce & Beat" />
              </Field>
            </div>
            <button className="button primary" type="submit">Add shift</button>
          </form>
        </Panel>
      )}
    </HubShell>
  );
}
