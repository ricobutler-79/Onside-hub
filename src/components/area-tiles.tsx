// The hub's areas as colour tiles: one per area, in its module colour, with its description and how
// many things are waiting. Used on the home page and on each group's own page.
import Link from 'next/link';
import type { ComponentType } from 'react';
import { themeClass, type Theme } from '@/lib/themes';

export type AreaTile = {
  /** The group it belongs to (the same names as the toolbar tabs). */
  group?: string;
  href: string;
  theme: Theme;
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  title: string;
  text: string;
  badge: number;
  /** The everyday areas are full colour; the rest are lighter, so a group of one colour doesn't read as a wall of it. */
  solid?: boolean;
};

export function AreaTiles({ areas }: { areas: AreaTile[] }) {
  return (
    <ul className="tiles">
      {areas.map((area) => (
        <li key={area.href}>
          <Link href={area.href} className={`tile ${themeClass(area.theme)}${area.solid ? '' : ' is-soft'}`}>
            <span className="tile-icon"><area.icon size={18} aria-hidden="true" /></span>
            <strong>{area.title}</strong>
            <small>{area.text}</small>
            {area.badge > 0 && <span className="tile-badge">{area.badge}<span className="visually-hidden"> waiting</span></span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The home page's areas, one block per group (Your team, Operations, Finance, Settings) under a heading in the group's
 * colour, so the tiles read as parts of the same hub as the toolbar above them.
 */
export function AreaGroups({ areas }: { areas: AreaTile[] }) {
  const groups = [...new Set(areas.map((area) => area.group ?? ''))];
  return (
    <div className="tile-groups">
      {groups.map((group) => {
        const items = areas.filter((area) => (area.group ?? '') === group);
        const waiting = items.reduce((sum, area) => sum + area.badge, 0);
        return (
          <section key={group} className={`tile-group tg-${Math.min(items.length, 6)} ${themeClass(items[0]?.theme ?? 'brand')}`} aria-label={group || 'Areas'}>
            {group && (
              <h2 className="home-heading">
                <span>{group}</span>
                {waiting > 0 && <small>{waiting} waiting</small>}
              </h2>
            )}
            <AreaTiles areas={items} />
          </section>
        );
      })}
    </div>
  );
}
