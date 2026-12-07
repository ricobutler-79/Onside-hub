'use client';

import { Building2, CalendarDays, ChevronDown, School, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';

type Option = { id: string; name: string };

/**
 * The dashboard's franchise, setting and month pickers. Choosing a franchise narrows the settings
 * to that franchise straight away, and every choice applies at once (no Show button to press).
 * Only ids and names are held here; the figures are loaded by the page from the address.
 */
export function FranchiseFilters({ franchises, settings, months, franchise, setting, month }: {
  franchises: Option[];
  settings: (Option & { franchise_id: string })[];
  months: { value: string; label: string }[];
  franchise: string;
  setting: string;
  month: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [chosen, setChosen] = useState({ franchise, setting, month });

  const apply = (next: typeof chosen) => {
    setChosen(next);
    const params = new URLSearchParams({ month: next.month });
    if (next.franchise) params.set('franchise', next.franchise);
    if (next.setting) params.set('setting', next.setting);
    router.push(`${pathname}?${params}`, { scroll: false });
  };
  const shown = settings.filter((s) => !chosen.franchise || s.franchise_id === chosen.franchise);

  return (
    <form className="fd-filters" method="get">
      <label className={`fd-pick${chosen.franchise ? ' is-set' : ''}`}>
        <span className="fd-pick-icon"><Building2 size={18} aria-hidden="true" /></span>
        <span className="fd-pick-label">Franchise</span>
        {/* A setting from another franchise is cleared when the franchise changes. */}
        <select name="franchise" value={chosen.franchise}
          onChange={(e) => apply({
            ...chosen, franchise: e.target.value,
            setting: settings.some((s) => s.id === chosen.setting && (!e.target.value || s.franchise_id === e.target.value)) ? chosen.setting : '',
          })}>
          <option value="">All franchises</option>
          {franchises.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
        <ChevronDown className="fd-pick-chevron" size={18} aria-hidden="true" />
      </label>
      <label className={`fd-pick${chosen.setting ? ' is-set' : ''}${shown.length === 0 ? ' is-empty' : ''}`}>
        <span className="fd-pick-icon"><School size={18} aria-hidden="true" /></span>
        <span className="fd-pick-label">Setting</span>
        <select name="setting" value={chosen.setting} disabled={shown.length === 0} onChange={(e) => apply({ ...chosen, setting: e.target.value })}>
          <option value="">{shown.length === 0 ? 'No settings yet' : 'All settings'}</option>
          {shown.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}{chosen.franchise ? '' : ` (${franchises.find((f) => f.id === s.franchise_id)?.name ?? ''})`}
            </option>
          ))}
        </select>
        <ChevronDown className="fd-pick-chevron" size={18} aria-hidden="true" />
      </label>
      <label className="fd-pick">
        <span className="fd-pick-icon"><CalendarDays size={18} aria-hidden="true" /></span>
        <span className="fd-pick-label">Month</span>
        <select name="month" value={chosen.month} onChange={(e) => apply({ ...chosen, month: e.target.value })}>
          <option value="all">All months</option>
          {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
        <ChevronDown className="fd-pick-chevron" size={18} aria-hidden="true" />
      </label>
      {(chosen.franchise || chosen.setting) && (
        <button className="fd-clear" type="button" onClick={() => apply({ franchise: '', setting: '', month: chosen.month })}>
          <X size={14} aria-hidden="true" /> Show all franchises
        </button>
      )}
      <noscript><button className="button accent" type="submit">Show</button></noscript>
    </form>
  );
}
