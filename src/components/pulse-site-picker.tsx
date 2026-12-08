'use client';

import { Building2, ChevronDown } from 'lucide-react';
import { useRouter } from 'next/navigation';

/** Jump to another setting's numbers for the same week. Only ids and names are held here. */
export function PulseSitePicker({ base, week, site, sites }: {
  base: string;
  week?: string;
  site: string;
  sites: { id: string; name: string }[];
}) {
  const router = useRouter();
  return (
    <label className="pn-pick">
      <Building2 size={17} aria-hidden="true" />
      <select aria-label="Setting" value={site} onChange={(e) => router.push(`${base}/${e.target.value}${week ? `?week=${week}` : ''}`)}>
        {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <ChevronDown size={17} aria-hidden="true" />
    </label>
  );
}
