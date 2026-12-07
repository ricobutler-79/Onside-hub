import Link from 'next/link';
import { Activity, ArrowRight, CalendarRange, CircleCheck, Grid2X2, PoundSterling, BookUser, CalendarDays, ClipboardList, FileSignature, School, Settings2, UsersRound, Wallet } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { groupFromSlug, themeClass, type Theme } from '@/lib/themes';
import { canRecruit, isHr, isOwner, requireMember } from '@/lib/auth';
import { expiringBy, staffPassport } from '@/lib/compliance';
import { param, type PageProps } from '@/components/ui';

export default async function ClubHomePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug);

  // "Needs action" counts for the strip and the badges. Row level security limits
  // these to what this user may see.
  const [checks, references, applications, countersign, leave, staff] = await Promise.all([
    supabase.from('checks').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('status', 'needs_action'),
    supabase.from('referee_requests').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('status', 'received'),
    supabase.from('applications').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('outcome', 'active'),
    supabase.from('signature_requests').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).eq('status', 'awaiting_employer'),
    supabase.from('leave_requests').select('id', { count: 'exact', head: true })
      .eq('org_id', club.id).or('status.eq.pending,cancel_requested.eq.true'),
    // Active staff with what the passport needs. Returns nothing for people who can't see staff records.
    supabase.from('people')
      .select('work_area, checks ( type, status ), qualifications ( category, title, completed_on, expires_on, no_expiry ), passport_exemptions ( item )')
      .eq('org_id', club.id).eq('status', 'active').limit(1000),
  ]);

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
  const showAttention = canRecruit(role) || isHr(role);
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
  ].filter((alert) => alert.show && alert.count > 0);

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
  const tab = groupFromSlug(param(query.group));
  const tiles = tab ? areas.filter((area) => area.group === tab) : [];
  if (tab && tiles.length > 0) {
    return (
      <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="home" group={tab}>
        <div className="intro">
          <span className="eyebrow">{club.name.toUpperCase()}</span>
          <h1>
            {tab}<span className="stop">.</span>
          </h1>
        </div>
        <ul className="group-tiles">
          {tiles.map((area) => (
            <li key={area.href}>
              <Link href={area.href} className={`group-tile ${themeClass(area.theme)}`}>
                <span className="group-tile-icon"><area.icon size={26} aria-hidden="true" /></span>
                <strong>{area.title}</strong>
                <small>{area.text}</small>
                {area.badge > 0 ? (
                  <span className="group-tile-badge">{area.badge} waiting</span>
                ) : (
                  <span className="group-tile-go">Open <ArrowRight size={16} aria-hidden="true" /></span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </HubShell>
    );
  }

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="home">
      <div className="intro">
        <span className="eyebrow">{club.name.toUpperCase()}</span>
        <h1>
          Team Hub<span className="stop">.</span>
        </h1>
      </div>

      {showAttention && (
        <section className="attention" aria-labelledby="attention-title">
          <h2 id="attention-title" className="group-title">
            Needs action
          </h2>
          {alerts.length === 0 ? (
            <p className="attention-clear">
              <CircleCheck size={20} aria-hidden="true" />
              All clear. Nothing is waiting on you.
            </p>
          ) : (
            <ul className="attention-list">
              {alerts.map((alert) => (
                <li key={alert.label(2)}>
                  <Link href={alert.href} className={`attention-item ${themeClass(alert.theme)}`}>
                    <strong>{alert.count}</strong>
                    <span>{alert.label(alert.count)}</span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {areas.length === 0 ? (
        <p className="muted">There’s nothing here for your role yet.</p>
      ) : (
        <div className="overview">
          {groups.map((group) => {
            const items = areas.filter((area) => area.group === group);
            return (
              <section key={group} className={`overview-card ${themeClass(items[0]?.theme ?? 'brand')}`} aria-label={group}>
                <div className="overview-brand">
                  <GroupIcon group={group} />
                  <h2>{group}</h2>
                  {waiting(items) > 0 ? (
                    <span className="overview-waiting">{waiting(items)} waiting</span>
                  ) : (
                    <span className="overview-count">
                      {items.length} {items.length === 1 ? 'area' : 'areas'}
                    </span>
                  )}
                </div>
                <ul className="overview-list">
                  {items.map((area) => (
                    <li key={area.href}>
                      <Link href={area.href} className={`overview-link ${themeClass(area.theme)}`}>
                        <span className="overview-icon">
                          <area.icon size={18} aria-hidden="true" />
                        </span>
                        <span className="overview-text">
                          <strong>{area.title}</strong>
                          <small>{area.text}</small>
                        </span>
                        {area.badge > 0 ? (
                          <span className="overview-badge">
                            {area.badge}
                            <span className="visually-hidden"> waiting</span>
                          </span>
                        ) : (
                          <ArrowRight className="overview-arrow" size={18} aria-hidden="true" />
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </HubShell>
  );
}

const groupIcons: Record<string, typeof UsersRound> = {
  'Your team': UsersRound,
  'My stuff': CalendarDays,
  Operations: Activity,
  Finance: PoundSterling,
  Settings: Settings2,
};

/** Large outline icon for a group's brand panel. */
function GroupIcon({ group }: { group: string }) {
  const Icon = groupIcons[group] ?? Grid2X2;
  return <Icon className="overview-brand-icon" size={120} strokeWidth={1.25} aria-hidden="true" />;
}
