import Link from 'next/link';
import { ArrowLeft, Grid2X2, LogOut, ShieldCheck, UsersRound, ClipboardList, BookUser, Settings2, FileSignature, CalendarDays, Wallet, Activity, CalendarRange, PoundSterling, School, ClipboardCheck } from 'lucide-react';
import { signOut } from '@/app/sign-in/actions';
import { canRecruit, isHr, isOwner } from '@/lib/auth';
import { groupSlug, sectionGroup, sectionTheme, themeClass, type Group, type Section } from '@/lib/themes';
import type { Club, Role } from '@/lib/types';

export type { Section };

/** The branded frame around every signed-in page. */
export function HubShell({
  club,
  role,
  email,
  finance = false,
  operations = false,
  section,
  group,
  root = false,
  children,
}: {
  club: Club;
  role: Role;
  email: string;
  finance?: boolean;
  operations?: boolean;
  section: Section;
  /** On the home page: the group whose tiles are showing, so its tab is lit. */
  group?: Group;
  /** A section's first page: shows a way back to its group's tiles (or home). Deeper pages bring their own back link. */
  root?: boolean;
  children: React.ReactNode;
}) {
  const base = `/${club.slug}`;
  const links: { key: Section; href: string; label: string; icon: typeof UsersRound; show: boolean }[] = [
    { key: 'people', href: `${base}/people`, label: 'People', icon: UsersRound, show: canRecruit(role) },
    { key: 'recruitment', href: `${base}/recruitment`, label: 'Recruitment', icon: ClipboardList, show: canRecruit(role) },
    { key: 'documents', href: `${base}/documents`, label: 'Contracts & policies', icon: FileSignature, show: isHr(role) },
    { key: 'leave', href: `${base}/leave`, label: 'Annual leave', icon: CalendarDays, show: isHr(role) },
    { key: 'central-record', href: `${base}/central-record`, label: 'Central record', icon: BookUser, show: isHr(role) },
    { key: 'zinc', href: `${base}/zinc`, label: 'Zinc checks', icon: ShieldCheck, show: isHr(role) },
    { key: 'observations', href: `${base}/observations`, label: 'Observations', icon: ClipboardCheck, show: isHr(role) },
    { key: 'pulse', href: `${base}/pulse`, label: 'Pulse', icon: Activity, show: operations },
    { key: 'rota', href: `${base}/rota`, label: 'Rota', icon: CalendarRange, show: operations },
    { key: 'payroll', href: `${base}/payroll`, label: 'Payroll', icon: PoundSterling, show: finance },
    { key: 'profit-share', href: `${base}/profit-share`, label: 'Profit share', icon: School, show: finance },
    { key: 'franchise', href: `${base}/franchise`, label: 'Franchises', icon: Wallet, show: finance },
    { key: 'team', href: `${base}/team`, label: 'Team & access', icon: Settings2, show: isOwner(role) },
  ];

  // Top row: one link per group, to that group's tiles (or straight to its page if it has only one).
  // Second row: the pages in the current group.
  const visible = links.filter((link) => link.show);
  const groupOf = (key: Section) => sectionGroup[key] as Group | null;
  const groups: { group: Group; first: (typeof visible)[number] }[] = [];
  for (const link of visible) {
    const group = groupOf(link.key);
    if (group && !groups.some((g) => g.group === group)) groups.push({ group, first: link });
  }
  const currentGroup = group ?? groupOf(section);
  const pagesIn = (g: Group) => visible.filter((link) => groupOf(link.key) === g);
  const onTiles = Boolean(group);
  const shellTheme = onTiles ? sectionTheme[pagesIn(currentGroup as Group)[0]?.key ?? 'home'] : sectionTheme[section];
  const subLinks = visible.filter((link) => currentGroup && groupOf(link.key) === currentGroup);

  return (
    <div className={`shell hub-work ${themeClass(shellTheme)}`}>
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="header">
        <Link className="brand" href={base} aria-label={`${club.name} Hub home`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/onside-coaching-reverse.png" alt="" width={2048} height={884} />
          <span className="brand-lockup">
            <strong>Team Hub</strong>
            <span>The {club.name} workspace</span>
          </span>
        </Link>
        <div className="account">
          <span className="account-email" title={email}>
            <small>Signed in</small>
            {email}
          </span>
          <form action={signOut}>
            <button type="submit">
              <LogOut size={18} aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </header>

      <nav className="section-bar" aria-label="Hub sections">
        <Link className="section-link home" href={base} aria-current={section === 'home' && !onTiles ? 'page' : undefined}>
          <Grid2X2 size={18} aria-hidden="true" />
          <span className="section-label">Home</span>
        </Link>
        {groups.map(({ group, first }) => (
          <Link
            key={group}
            className={`section-link ${themeClass(group === currentGroup ? shellTheme : sectionTheme[first.key])}`}
            href={pagesIn(group).length > 1 ? `${base}?group=${groupSlug[group]}` : first.href}
            aria-current={group === currentGroup ? 'true' : undefined}
          >
            <first.icon size={18} aria-hidden="true" />
            <span className="section-label">{group}</span>
          </Link>
        ))}
      </nav>
      {subLinks.length > 1 && (
        <nav className="sub-bar" aria-label={`${currentGroup} pages`}>
          {subLinks.map((link) => (
            <Link
              key={link.key}
              className={`sub-link ${themeClass(sectionTheme[link.key])}`}
              href={link.href}
              aria-current={!onTiles && section === link.key ? 'page' : undefined}
            >
              <link.icon size={16} aria-hidden="true" />
              {link.label}
            </Link>
          ))}
        </nav>
      )}

      <main id="content" className="main">
        {(root || onTiles) && (
          <Link className="back-link" href={!onTiles && currentGroup && pagesIn(currentGroup).length > 1 ? `${base}?group=${groupSlug[currentGroup]}` : base}>
            <ArrowLeft size={16} aria-hidden="true" />
            {!onTiles && currentGroup && pagesIn(currentGroup).length > 1 ? currentGroup : 'Home'}
          </Link>
        )}
        {children}
      </main>

      <footer className="footer">
        <strong>ONSIDE COACHING</strong>
        <span>
          <ShieldCheck size={15} aria-hidden="true" />
          Your team workspace
        </span>
      </footer>
    </div>
  );
}
