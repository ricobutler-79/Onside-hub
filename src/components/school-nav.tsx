// The school's way around its profit share pages: Overview and the governors' report stay in
// view, with every month one tap away and arrows to step through them.
import Link from 'next/link';
import { BarChart3, ChevronLeft, ChevronRight, LayoutGrid } from 'lucide-react';
import type { SchoolNavItem } from '@/lib/school-nav';

const short = (month: string) =>
  new Date(`${month.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export function SchoolNav({ items, current, overviewHref = '/apply', reportHref }: {
  items: SchoolNavItem[];
  /** 'overview', 'report', or the key of the statement being read. */
  current: string;
  /** The hub's "View as the school" passes its own addresses; the school's portal uses the defaults. */
  overviewHref?: string;
  reportHref?: string;
}) {
  if (items.length === 0) return null;
  const at = items.findIndex((i) => i.key === current);
  const here = at >= 0 ? items[at]! : null;
  const sameSite = here ? items.filter((i) => i.site === here.site) : items;
  const pos = here ? sameSite.findIndex((i) => i.key === here.key) : -1;
  const prev = pos > 0 ? sameSite[pos - 1] : undefined;
  const next = pos >= 0 && pos < sameSite.length - 1 ? sameSite[pos + 1] : undefined;
  const manySites = new Set(items.map((i) => i.site)).size > 1;
  const hasDrafts = items.some((i) => i.draft);
  return (
    <nav className="snav no-print" aria-label="Profit share">
      <div className="snav-main">
        <Link href={overviewHref} aria-current={current === 'overview' ? 'page' : undefined}><LayoutGrid size={15} aria-hidden="true" /> Overview</Link>
        <Link href={reportHref ?? (hasDrafts && !items.some((i) => !i.draft) ? '/apply/statements/report?preview=1' : '/apply/statements/report')}
          aria-current={current === 'report' ? 'page' : undefined}><BarChart3 size={15} aria-hidden="true" /> Report for governors</Link>
        {here && (
          <span className="snav-step">
            {prev ? <Link href={prev.href} aria-label={`Previous month, ${short(prev.month)}`}><ChevronLeft size={16} aria-hidden="true" /></Link> : <span aria-hidden="true"><ChevronLeft size={16} /></span>}
            {next ? <Link href={next.href} aria-label={`Next month, ${short(next.month)}`}><ChevronRight size={16} aria-hidden="true" /></Link> : <span aria-hidden="true"><ChevronRight size={16} /></span>}
          </span>
        )}
      </div>
      <ol className="snav-months">
        {items.map((item) => (
          <li key={item.key}>
            <Link href={item.href} className={item.draft ? 'is-draft' : undefined} aria-current={item.key === current ? 'page' : undefined}
              title={`${item.site}${item.draft ? ' · draft for review' : ''}`}>
              {manySites && <small>{item.site}</small>}
              {short(item.month)}
              {item.draft && <em>draft</em>}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
