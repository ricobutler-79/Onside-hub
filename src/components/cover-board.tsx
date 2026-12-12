'use client';

import { useMemo, useState } from 'react';

type Option = [id: string, group: string, detail: string];
export type CoverGap = {
  id: string; dayLabel: string; span: string; label: string; site: string; leave?: string;
  starts: string; ends: string; note?: string; options: Option[];
};

/**
 * The cover board: every shift that needs cover this week, by school. Tap one and a sheet
 * shows who's free for it; nothing saves until Confirm, which says exactly who goes where.
 * The server action still checks everything and refuses double-bookings.
 */
export function CoverBoard({ action, hiddenFields, people, groups, gaps, focus, fullHrefs }: {
  action: (form: FormData) => Promise<void>;
  hiddenFields: Record<string, string>;
  people: Record<string, string>;
  groups: { key: string; label: string }[];
  gaps: CoverGap[];
  focus: string;
  fullHrefs: Record<string, string>;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [choice, setChoice] = useState('');
  const [query, setQuery] = useState('');
  const [more, setMore] = useState(false);

  const bySite = useMemo(() => {
    const map = new Map<string, CoverGap[]>();
    for (const g of gaps) map.set(g.site, [...(map.get(g.site) ?? []), g]);
    return [...map.entries()];
  }, [gaps]);

  const gap = gaps.find((g) => g.id === open) ?? null;
  const pick = (id: string) => { setOpen(id); setChoice(''); setQuery(''); setMore(false); };
  const close = () => { setOpen(null); setChoice(''); };

  const q = query.trim().toLowerCase();
  const options = gap ? gap.options.filter(([id]) => !q || (people[id] ?? '').toLowerCase().includes(q)) : [];
  const offered = new Set(gap?.options.map(([id]) => id));
  const others = Object.entries(people).filter(([id]) => !offered.has(id)).sort((a, b) => a[1].localeCompare(b[1], 'en-GB'));
  const chosenName = choice ? people[choice] : '';
  const LIMIT = 5;

  return (
    <div className="cb">
      <p className="cb-intro"><strong>{gaps.length}</strong> shift{gaps.length === 1 ? '' : 's'} need cover this week. Tap one to see who’s free.</p>
      {bySite.map(([site, list]) => (
        <section key={site} className="cb-site" aria-label={site}>
          <h3>{site}<span>{list.length}</span></h3>
          <ul>
            {list.map((g) => (
              <li key={g.id}>
                <button type="button" className={`cb-gap${g.id === focus ? ' is-focus' : ''}`} onClick={() => pick(g.id)}>
                  <span className="cb-when"><b>{g.dayLabel}</b><span>{g.span}</span></span>
                  <span className="cb-what">{g.label}{g.leave && <small>{g.leave} on leave</small>}</span>
                  <span className="cb-go">{g.options.length} free ›</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {gap && (
        <div className="cb-sheet-wrap">
          <button type="button" className="cb-sheet-back" aria-label="Close" onClick={close} />
          <form className="cb-sheet" role="dialog" aria-label={`Cover ${gap.dayLabel} ${gap.span}`} action={action}>
            {Object.entries(hiddenFields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
            <input type="hidden" name="shift_id" value={gap.id} />
            <input type="hidden" name="person_id" value={choice} />
            <input type="hidden" name="scope" value="one" />
            <input type="hidden" name="starts_at" value={gap.starts} />
            <input type="hidden" name="ends_at" value={gap.ends} />
            <input type="hidden" name="label" value={gap.label} />
            {gap.note && <input type="hidden" name="note" value={gap.note} />}

            <header className="cb-sheet-head">
              <div>
                <b>{gap.dayLabel} · {gap.span}</b>
                <span>{gap.site} · {gap.label}{gap.leave ? ` · ${gap.leave} on leave` : ''}</span>
              </div>
              <button type="button" className="cb-x" aria-label="Close" onClick={close}>✕</button>
            </header>

            <input className="cb-search" type="search" placeholder="Search who’s free" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search who’s free" />

            <div className="cb-pool">
              {options.length === 0 && <p className="cb-none">{q ? 'Nobody free with that name.' : 'Nobody is free at this time.'}</p>}
              {groups.map((g) => {
                const inGroup = options.filter(([, group]) => group === g.key);
                if (!inGroup.length) return null;
                const shown = more || q ? inGroup : inGroup.slice(0, LIMIT);
                return (
                  <div key={g.key} className={`cc-group is-${g.key}`}>
                    <small>{g.label}</small>
                    {shown.map(([id, , detail]) => (
                      <label key={id} className="cc-row">
                        <input type="radio" name="cover_pick" value={id} checked={choice === id} onChange={() => setChoice(id)} />
                        <span className="cc-name">{people[id]}</span>
                        <span className="cc-detail">{detail}</span>
                      </label>
                    ))}
                    {!more && !q && inGroup.length > LIMIT && (
                      <button type="button" className="cc-more" onClick={() => setMore(true)}>+ {inGroup.length - LIMIT} more</button>
                    )}
                  </div>
                );
              })}
              <label className="cc-other">
                <span>Someone else</span>
                <select value={offered.has(choice) ? '' : choice} onChange={(e) => setChoice(e.target.value)}>
                  <option value="">Booked or not listed…</option>
                  {others.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              {choice && !offered.has(choice) && (
                <label className="cb-move">
                  <input type="checkbox" name="move" value="yes" />
                  <span>If they’re booked at this time, move them here (their other shift will need cover)</span>
                </label>
              )}
            </div>

            <div className="cc-confirm">
              <p aria-live="polite">{chosenName ? <>Put <strong>{chosenName}</strong> on {gap.dayLabel}, {gap.span} at {gap.site}</> : <>Choose who covers this shift</>}</p>
              <button className="button accent" type="submit" name="intent" value="save" disabled={!choice}>
                {chosenName ? `Confirm ${chosenName.split(' ')[0]}` : 'Choose someone'}
              </button>
              <a className="cb-full" href={fullHrefs[gap.id]}>More options for this shift (every week, times, delete)</a>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
