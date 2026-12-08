'use client';

import { ChevronDown, Search } from 'lucide-react';

type Option = { value: string; label: string };

/**
 * The rota's search box and its setting and session pickers. A plain GET form: choosing from
 * a picker applies straight away, and Enter in the search box applies the search. Only the
 * choices are held here; the page loads the shifts from the address.
 */
export function RotaFilters({ keep, sites, bands, site, band, q }: {
  keep: Record<string, string>;
  sites: Option[];
  bands: Option[];
  site: string;
  band: string;
  q: string;
}) {
  return (
    <form className="rota-filter" method="get"
      onChange={(e) => { if (e.target instanceof HTMLSelectElement) e.currentTarget.requestSubmit(); }}>
      {Object.entries(keep).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <label className="rota-search">
        <Search size={18} aria-hidden="true" />
        <input type="search" name="q" defaultValue={q} placeholder="Find staff or club" aria-label="Find staff or club" enterKeyHint="search" />
      </label>
      <label className="rota-pick">
        <select name="site" defaultValue={site} aria-label="Setting">
          <option value="">All settings</option>
          {sites.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <ChevronDown size={18} aria-hidden="true" />
      </label>
      <label className="rota-pick">
        <select name="band" defaultValue={band} aria-label="Session">
          <option value="">All sessions</option>
          {bands.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
        </select>
        <ChevronDown size={18} aria-hidden="true" />
      </label>
    </form>
  );
}
