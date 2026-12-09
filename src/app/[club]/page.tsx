import Link from 'next/link';
import { Activity, ArrowRight, CalendarRange, CircleCheck, PoundSterling, BookUser, CalendarDays, ClipboardList, FileSignature, School, Settings2, UsersRound, Wallet } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { groupFromSlug, themeClass, type Theme } from '@/lib/themes';
import { canRecruit, isHr, isOwner, requireMember } from '@/lib/auth';
import { expiringBy, staffPassport } from '@/lib/compliance';
import { param, type PageProps } from '@/components/ui';
import { formatPounds } from '@/lib/labels';
import { payPeriod, periodRange } from '@/lib/rota';

export default async function ClubHomePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug);

  // A toolbar tab (Your team, Operations, Finance) shows only that group's tiles, so it reads only
  // what those tiles show: the "waiting" badges, which all belong to Your team. The full home page
  // also needs the staff passports and today's rota and Pulse figures.
  const asked = groupFromSlug(param(query.group));
  const canOpen = { 'Your team': canRecruit(role), Operations: operations, Finance: finance, Settings: isOwner(role) };
  const tab = asked && canOpen[asked] ? asked : undefined;
  const home = !tab;
  const badges = home || tab === 'Your team';
  const londonToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const none = Promise.resolve({ count: 0, data: null });

  // "Needs action" counts for the strip and the badges, and today at a glance: live figures from
  // the areas this user can open. Row level security limits these to what this user may see. Each
  // is a count or a total the database already works out; nothing is calculated here beyond adding
  // rows up. Everything is asked for at once.
  const [checks, references, applications, countersign, leave, staff, shiftsToday, coverToday, unlinked, pulseLatest] = await Promise.all([
    badges ? supabase.from('checks').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('status', 'needs_action') : none,
    badges ? supabase.from('referee_requests').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('status', 'received') : none,
    badges ? supabase.from('applications').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('outcome', 'active') : none,
    badges ? supabase.from('signature_requests').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('status', 'awaiting_employer') : none,
    badges ? supabase.from('leave_requests').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).or('status.eq.pending,cancel_requested.eq.true') : none,
    // Active staff with what the passport needs. Returns nothing for people who can't see staff records.
    home ? supabase.from('people')
      .select('work_area, checks ( type, status ), qualifications ( category, title, completed_on, expires_on, no_expiry ), passport_exemptions ( item )')
      .eq('org_id', club.id).eq('status', 'active').limit(1000) : none,
    home && operations ? supabase.from('shifts').select('id', { count: 'exact', head: true }).eq('org_id', club.id).eq('status', 'planned').eq('shift_date', londonToday) : none,
    home && operations ? supabase.from('rota_cover').select('id', { count: 'exact', head: true }).eq('org_id', club.id).eq('shift_date', londonToday) : none,
    home && operations ? supabase.from('rota_unlinked').select('name', { count: 'exact', head: true }).eq('org_id', club.id) : none,
    home && operations ? supabase.from('weekly_report_totals').select('week_start, bookings, gross_pence').eq('org_id', club.id).order('week_start', { ascending: false }).limit(60) : none,
  ]);
  const pulseRows = ((pulseLatest.data ?? []) as { week_start: string; bookings: number; gross_pence: number }[]);
  const pulseWeek = pulseRows[0]?.week_start;
  const pulseThisWeek = pulseRows.filter((r) => r.week_start === pulseWeek);
  const period = payPeriod(londonToday);
  const shortDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  // Passport training: who has a gap, and whose training runs out in the next 60 days.
  type StaffRow = Parameters<typeof staffPassport>[0] & {
    checks: Parameters<typeof staffPassport>[1];
    qualifications: Parameters<typeof staffPassport>[2] | null;
    passport_exemptions: { item: string }[] | null;
  };
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const passports = ((staff.data ?? []) as unknown as StaffRow[]).map((p) =>
    staffPassport(p, p.checks, p.qualifications ?? [], today, (p.passport_exemptions ?? []).map((e) => e.item)));
  const isTraining = (key: string) => key !== 'identity' && key !== 'right_to_work' && key !== 'dbs';
  const trainingGaps = passports.filter((items) => items.some((i) => !i.ok && isTraining(i.key))).length;
  const trainingExpiring = passports.filter((items) => expiringBy(items, soon).length > 0).length;

  const n = (result: { count: number | null }) => result.count ?? 0;
  const words = (count: number, one: string, many: string) => (count === 1 ? one : many);

  // Things waiting on this user, shown first. Only items with something to do appear.
  const showAttention = canRecruit(role) || isHr(role) || operations;
  const alerts = [
    {
      show: canRecruit(role),
      count: n(checks),
      label: (c: number) => words(c, 'check needs action', 'checks need action'),
      href: `/${club.slug}/people`,
      theme: 'people' as Theme,
    },
    {
      show: canRecruit(role),
      count: n(references),
      label: (c: number) => words(c, 'reference to review', 'references to review'),
      href: `/${club.slug}/recruitment`,
      theme: 'people' as Theme,
    },
    {
      show: isHr(role),
      count: n(countersign),
      label: (c: number) => words(c, 'document to countersign', 'documents to countersign'),
      href: `/${club.slug}/documents`,
      theme: 'people' as Theme,
    },
    {
      show: isHr(role),
      count: n(leave),
      label: (c: number) => words(c, 'leave request to decide', 'leave requests to decide'),
      href: `/${club.slug}/leave`,
      theme: 'people' as Theme,
    },
    {
      show: canRecruit(role),
      count: trainingGaps,
      label: (c: number) => words(c, 'person with training missing or expired', 'people with training missing or expired'),
      href: `/${club.slug}/people?status=active`,
      theme: 'brand' as Theme,
    },
    {
      show: canRecruit(role),
      count: trainingExpiring,
      label: (c: number) => words(c, 'person with training expiring in 60 days', 'people with training expiring in 60 days'),
      href: `/${club.slug}/people?status=active`,
      theme: 'brand' as Theme,
    },
    {
      show: operations,
      count: n(coverToday),
      label: (c: number) => words(c, 'shift needs cover today', 'shifts need cover today'),
      href: `/${club.slug}/rota?tab=today`,
      theme: 'brand' as Theme,
    },
    {
      show: operations,
      count: n(unlinked),
      label: (c: number) => words(c, 'rota name to link to staff', 'rota names to link to staff'),
      href: `/${club.slug}/rota?tab=link`,
      theme: 'rota' as Theme,
    },
  ].filter((alert) => alert.show && alert.count > 0);

  const glance = [
    {
      show: operations, theme: 'rota' as Theme, icon: CalendarRange, href: `/${club.slug}/rota`,
      label: 'Rota today', alert: false, value: String(n(shiftsToday)), note: n(shiftsToday) === 1 ? 'shift' : 'shifts',
    },
    {
      show: operations, theme: (n(coverToday) > 0 ? 'brand' : 'pulse') as Theme, icon: CircleCheck, href: `/${club.slug}/rota?tab=today`,
      label: 'Cover today', alert: n(coverToday) > 0, value: String(n(coverToday)), note: n(coverToday) > 0 ? 'Open the Today tab' : 'Everything is covered',
    },
    {
      show: operations && Boolean(pulseWeek), theme: 'pulse' as Theme, icon: Activity, href: `/${club.slug}/pulse`,
      label: 'Bookings', alert: false, value: pulseThisWeek.reduce((t, r) => t + Number(r.bookings), 0).toLocaleString('en-GB'),
      note: pulseWeek ? `${formatPounds(pulseThisWeek.reduce((t, r) => t + Number(r.gross_pence), 0))} · w/c ${shortDate(pulseWeek)}` : '',
    },
    {
      show: canRecruit(role), theme: 'people' as Theme, icon: UsersRound, href: `/${club.slug}/people?status=active`,
      label: 'Active staff', alert: false, value: String(passports.length), note: `${n(applications)} applicant${n(applications) === 1 ? '' : 's'} in progress`,
    },
    {
      show: finance, theme: 'finance' as Theme, icon: PoundSterling, href: `/${club.slug}/payroll`,
      label: 'Pay period', alert: false, value: new Date(`${period}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
      note: `${shortDate(periodRange(period).start)} to ${shortDate(periodRange(period).end)}`,
    },
  ].filter((item) => item.show);

  const areas = [
    {
      show: canRecruit(role),
      group: 'Your team',
      href: `/${club.slug}/people`,
      theme: 'people' as Theme,
      icon: UsersRound,
      title: 'People',
      text: 'Staff, applicants, checks and documents.',
      badge: n(checks),
    },
    {
      show: canRecruit(role),
      group: 'Your team',
      href: `/${club.slug}/recruitment`,
      theme: 'people' as Theme,
      icon: ClipboardList,
      title: 'Recruitment',
      text: `Vacancies, references and clearance to start. ${n(applications)} in progress.`,
      badge: n(references),
    },
    {
      show: isHr(role),
      group: 'Your team',
      href: `/${club.slug}/documents`,
      theme: 'people' as Theme,
      icon: FileSignature,
      title: 'Contracts & policies',
      text: 'Send for e-signature and countersign.',
      badge: n(countersign),
    },
    {
      show: isHr(role),
      group: 'Your team',
      href: `/${club.slug}/leave`,
      theme: 'people' as Theme,
      icon: CalendarDays,
      title: 'Annual leave',
      text: 'Approve leave, allowances and closures.',
      badge: n(leave),
    },
    {
      show: isHr(role),
      group: 'Your team',
      href: `/${club.slug}/central-record`,
      theme: 'people' as Theme,
      icon: BookUser,
      title: 'Central record',
      text: 'Identity, right to work, DBS and training in one register.',
      badge: 0,
    },
    {
      show: role === 'staff',
      group: 'My stuff',
      href: '/apply',
      theme: 'brand' as Theme,
      icon: CalendarDays,
      title: 'Leave & documents',
      text: 'Your shifts, annual leave, contract and policies.',
      badge: 0,
    },
    {
      show: operations,
      group: 'Operations',
      href: `/${club.slug}/pulse`,
      theme: 'pulse' as Theme,
      icon: Activity,
      title: 'Pulse',
      text: 'Weekly bookings, occupancy and full sessions.',
      badge: 0,
    },
    {
      show: operations,
      group: 'Operations',
      href: `/${club.slug}/rota`,
      theme: 'rota' as Theme,
      icon: CalendarRange,
      title: 'Rota',
      text: 'Who’s working where and shifts that need cover.',
      badge: 0,
    },
    {
      show: finance,
      group: 'Finance',
      href: `/${club.slug}/payroll`,
      theme: 'finance' as Theme,
      icon: PoundSterling,
      title: 'Payroll',
      text: 'Confirm shifts and hand each pay period to payroll.',
      badge: 0,
    },
    {
      show: finance,
      group: 'Finance',
      href: `/${club.slug}/profit-share`,
      theme: 'finance' as Theme,
      icon: School,
      title: 'Profit share',
      text: 'Monthly statements for each partner school.',
      badge: 0,
    },
    {
      show: finance,
      group: 'Finance',
      href: `/${club.slug}/franchise`,
      theme: 'finance' as Theme,
      icon: Wallet,
      title: 'Franchises',
      text: 'Monthly sales and management service fees.',
      badge: 0,
    },
    {
      show: isOwner(role),
      group: 'Settings',
      href: `/${club.slug}/team`,
      theme: 'brand' as Theme,
      icon: Settings2,
      title: 'Team & access',
      text: 'Invite colleagues and choose what each can do.',
      badge: 0,
    },
  ].filter((area) => area.show);

  const groups = [...new Set(areas.map((area) => area.group))];
  const waiting = (items: typeof areas) => items.reduce((sum, area) => sum + area.badge, 0);

  // A toolbar tab (Your team, Operations, Finance) opens just that group, as tiles to choose from.
  const tiles = tab ? areas.filter((area) => area.group === tab) : [];
  if (tab && tiles.length > 0) {
    return (
      <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="home" group={tab}>
        <section className={`board is-group ${themeClass(tiles[0]?.theme ?? 'brand')}`} aria-label={tab}>
          <div className="board-head">
            <p className="board-club">{club.name}</p>
            <h1>
              {tab}
              {waiting(tiles) > 0 && <span>{waiting(tiles)} waiting</span>}
            </h1>
          </div>
        </section>
        <ul className="fixtures">
          {tiles.map((area) => (
            <li key={area.href}>
              <Link href={area.href} className={`fixture ${themeClass(area.theme)}`}>
                <span className="fixture-icon"><area.icon size={18} aria-hidden="true" /></span>
                <span>
                  <strong>{area.title}</strong>
                  <small>{area.text}</small>
                </span>
                {area.badge > 0 ? (
                  <span className="squad-badge">{area.badge}<span className="visually-hidden"> waiting</span></span>
                ) : (
                  <span className="fixture-go">Open <ArrowRight size={16} aria-hidden="true" /></span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </HubShell>
    );
  }

  const day = new Date(`${londonToday}T12:00:00Z`);
  const ranked = [...alerts].sort((a, b) => b.count - a.count);
  const most = ranked[0]?.count ?? 1;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="home">
      <section className="board" aria-label="Today">
        <div className="board-head">
          <p className="board-club">{club.name}</p>
          <h1>
            {day.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}
            <span>{day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}</span>
          </h1>
        </div>
        {glance.length > 0 && (
          <ul className="board-scores">
            {glance.map((item) => (
              <li key={item.label}>
                <Link href={item.href} className={`board-score ${themeClass(item.theme)}${item.alert ? ' is-alert' : ''}`}>
                  <span className="board-label">{item.label}</span>
                  <strong>{item.value}</strong>
                  <small>{item.note}</small>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {areas.length === 0 ? (
        <p className="muted">There’s nothing here for your role yet.</p>
      ) : (
        <div className={showAttention ? 'home-cols' : undefined}>
          {showAttention && (
            <section aria-labelledby="attention-title">
              <h2 id="attention-title" className="home-heading">
                Needs action {ranked.length > 0 && <small>biggest first</small>}
              </h2>
              {ranked.length === 0 ? (
                <p className="league-clear">
                  <CircleCheck size={20} aria-hidden="true" />
                  All clear. Nothing is waiting on you.
                </p>
              ) : (
                <ol className="league">
                  {ranked.map((alert) => (
                    <li key={alert.label(2)}>
                      <Link href={alert.href} className={`league-row ${themeClass(alert.theme)}`}>
                        <strong>{alert.count}</strong>
                        <span>{alert.label(alert.count)}</span>
                        <ArrowRight size={16} aria-hidden="true" />
                        <meter min={0} max={most} value={alert.count} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}

          <section aria-labelledby="areas-title">
            <h2 id="areas-title" className="home-heading">Go to</h2>
            <div className="squad">
              {groups.map((group) => {
                const items = areas.filter((area) => area.group === group);
                return (
                  <section key={group} className={`squad-col ${themeClass(items[0]?.theme ?? 'brand')}`} aria-label={group}>
                    <h2>
                      <span>{group}</span>
                      {waiting(items) > 0 && <em>{waiting(items)} waiting</em>}
                    </h2>
                    <ul>
                      {items.map((area) => (
                        <li key={area.href}>
                          <Link href={area.href} className={`squad-link ${themeClass(area.theme)}`}>
                            <area.icon size={16} aria-hidden="true" />
                            <span>
                              <strong>{area.title}</strong>
                              <small>{area.text}</small>
                            </span>
                            {area.badge > 0 ? (
                              <span className="squad-badge">
                                {area.badge}
                                <span className="visually-hidden"> waiting</span>
                              </span>
                            ) : (
                              <ArrowRight className="squad-arrow" size={16} aria-hidden="true" />
                            )}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </HubShell>
  );
}
