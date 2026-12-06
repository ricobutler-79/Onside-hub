import Link from 'next/link';
import { Activity, ArrowRight, CalendarRange, PoundSterling, BookUser, CalendarDays, ClipboardList, FileSignature, School, Settings2, UsersRound, Wallet } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { themeClass, type Theme } from '@/lib/themes';
import { canRecruit, isHr, isOwner, requireMember } from '@/lib/auth';
import type { PageProps } from '@/components/ui';

export default async function ClubHomePage({ params }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug);

  // Small "needs attention" counts for the tiles. Row level security limits
  // these to what this user may see.
  const [checks, references, applications, countersign, leave] = await Promise.all([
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
  ]);

  const tiles = [
    {
      show: canRecruit(role),
      href: `/${club.slug}/people`,
      theme: 'people' as Theme,
      icon: UsersRound,
      category: 'PEOPLE',
      title: 'People',
      text: 'Staff and applicants, their safer-recruitment checks and documents.',
      note: checks.count ? `${checks.count} check${checks.count === 1 ? '' : 's'} need action` : 'Open people',
    },
    {
      show: canRecruit(role),
      href: `/${club.slug}/recruitment`,
      theme: 'people' as Theme,
      icon: ClipboardList,
      category: 'RECRUITMENT',
      title: 'Recruitment',
      text: 'Vacancies, applications, references and clearance to start.',
      note: references.count
        ? `${references.count} reference${references.count === 1 ? '' : 's'} to review`
        : `${applications.count ?? 0} in progress`,
    },
    {
      show: isHr(role),
      href: `/${club.slug}/documents`,
      theme: 'people' as Theme,
      icon: FileSignature,
      category: 'PAPERWORK',
      title: 'Contracts & policies',
      text: 'Send contracts and policies for e-signature, and countersign them.',
      note: countersign.count
        ? `${countersign.count} to countersign`
        : 'Open templates',
    },
    {
      show: isHr(role),
      href: `/${club.slug}/leave`,
      theme: 'people' as Theme,
      icon: CalendarDays,
      category: 'TIME OFF',
      title: 'Annual leave',
      text: 'Approve leave, see who’s off, and keep allowances and closures up to date.',
      note: leave.count ? `${leave.count} request${leave.count === 1 ? '' : 's'} to decide` : 'Open leave',
    },
    {
      show: isHr(role),
      href: `/${club.slug}/central-record`,
      theme: 'people' as Theme,
      icon: BookUser,
      category: 'COMPLIANCE',
      title: 'Central record',
      text: 'Every person’s identity, right to work, DBS and training checks in one register.',
      note: 'Open register',
    },
    {
      show: role === 'staff',
      href: '/apply',
      theme: 'brand' as Theme,
      icon: CalendarDays,
      category: 'MY STUFF',
      title: 'Leave & documents',
      text: 'See your shifts, book annual leave, and sign your contract and policies.',
      note: 'Open the Onside portal',
    },
    {
      show: operations,
      href: `/${club.slug}/pulse`,
      theme: 'pulse' as Theme,
      icon: Activity,
      category: 'OPERATIONS',
      title: 'Pulse',
      text: 'Weekly bookings, occupancy and full sessions for every site.',
      note: 'Open this week',
    },
    {
      show: operations,
      href: `/${club.slug}/rota`,
      theme: 'rota' as Theme,
      icon: CalendarRange,
      category: 'OPERATIONS',
      title: 'Rota',
      text: 'Who’s working where, shifts that need cover, and the regular sessions at each site.',
      note: 'Open the rota',
    },
    {
      show: finance,
      href: `/${club.slug}/payroll`,
      theme: 'finance' as Theme,
      icon: PoundSterling,
      category: 'FINANCE',
      title: 'Payroll',
      text: 'Confirm worked shifts, hand each pay period to payroll, and set up new starters.',
      note: 'Open payroll',
    },
    {
      show: finance,
      href: `/${club.slug}/profit-share`,
      theme: 'finance' as Theme,
      icon: School,
      category: 'FINANCE',
      title: 'Profit share',
      text: 'Monthly statements of each partner school’s share, published to the school’s portal.',
      note: 'Open profit share',
    },
    {
      show: finance,
      href: `/${club.slug}/franchise`,
      theme: 'finance' as Theme,
      icon: Wallet,
      category: 'FINANCE',
      title: 'Franchises',
      text: 'Monthly sales for each franchise setting and the management service fee due.',
      note: 'Open franchises',
    },
    {
      show: isOwner(role),
      href: `/${club.slug}/team`,
      theme: 'brand' as Theme,
      icon: Settings2,
      category: 'SETTINGS',
      title: 'Team & access',
      text: 'Invite colleagues and choose what each person can do.',
      note: 'Manage access',
    },
  ].filter((tile) => tile.show);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="home">
      <div className="intro">
        <span className="eyebrow">{club.name.toUpperCase()}</span>
        <h1>
          Team Hub<span className="stop">.</span>
        </h1>
        <p>Everything you need to recruit safely and keep your team’s records in order.</p>
      </div>
      {tiles.length === 0 ? (
        <p className="muted">There’s nothing here for your role yet.</p>
      ) : (
        <div className="tiles">
          {tiles.map((tile) => (
            <Link key={tile.href} href={tile.href} className={`tile ${themeClass(tile.theme)}`}>
              <span className="tile-top">
                <span className="tile-icon">
                  <tile.icon size={20} aria-hidden="true" />
                </span>
                <span className="tile-category">{tile.category}</span>
              </span>
              <h2>{tile.title}</h2>
              <p>{tile.text}</p>
              <span className="tile-open">
                {tile.note}
                <span className="tile-arrow">
                  <ArrowRight size={18} aria-hidden="true" />
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </HubShell>
  );
}
