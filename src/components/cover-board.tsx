'use client';

import { useMemo, useState } from 'react';

type Option = [id: string, group: string, detail: string];
export type CoverGap = {
  id: string; dayLabel: string; span: string; label: string; site: string; leave?: string;
  starts: string; ends: string; note?: string; options: Option[];
};

/**
 * The cover board: every shift that needs cover this week, by school, one compact row each with a
 * staff drop-down. Choosing someone shows a Confirm button for that row; nothing saves until it is
 * pressed. The server action still checks everything and refuses double-bookings.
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
  const bySite = useMemo(() => {
    const map = new Map<string, CoverGap[]>();
    for (const g of gaps) map.set(g.site, [...(map.get(g.site) ?? []), g]);
    return [...map.entries()];
  }, [gaps]);
  const everyone = useMemo(() => Object.entries(people).sort((a, b) => a[1].localeCompare(b[1], 'en-GB')), [people]);

  return (
    <div className="cb">
      <p className="cb-intro"><strong>{gaps.length}</strong> shift{gaps.length === 1 ? '' : 's'} need cover this week.</p>
      {bySite.map(([site, list]) => (
        <section key={site} className="cb-site" aria-label={site}>
          <h3>{site}<span>{list.length}</span></h3>
          <ul>
            {list.map((g) => (
              <CoverRow key={g.id} gap={g} focus={g.id === focus} action={action} hiddenFields={hiddenFields}
                people={people} groups={groups} everyone={everyone} fullHref={fullHrefs[g.id] ?? '#'} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CoverRow({ gap, focus, action, hiddenFields, people, groups, everyone, fullHref }: {
  gap: CoverGap; focus: boolean; action: (form: FormData) => Promise<void>; hiddenFields: Record<string, string>;
  people: Record<string, string>; groups: { key: string; label: string }[]; everyone: [string, string][]; fullHref: string;
}) {
  const [choice, setChoice] = useState('');
  const free = new Set(gap.options.map(([id]) => id));
  const booked = everyone.filter(([id]) => !free.has(id));
  const isBooked = Boolean(choice) && !free.has(choice);
  const name = choice ? people[choice] ?? '' : '';

  return (
    <li className={`cb-row${focus ? ' is-focus' : ''}${choice ? ' is-chosen' : ''}`}>
      <form action={action}>
        {Object.entries(hiddenFields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input type="hidden" name="shift_id" value={gap.id} />
        <input type="hidden" name="person_id" value={choice} />
        <input type="hidden" name="scope" value="one" />
        <input type="hidden" name="starts_at" value={gap.starts} />
        <input type="hidden" name="ends_at" value={gap.ends} />
        <input type="hidden" name="label" value={gap.label} />
        {gap.note && <input type="hidden" name="note" value={gap.note} />}

        <span className="cb-when"><b>{gap.dayLabel}</b><span>{gap.span}</span></span>
        <span className="cb-what">{gap.label}{gap.leave && <small>{gap.leave} on leave</small>}</span>
        <select className="cb-pick" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label={`Who covers ${gap.dayLabel} ${gap.span} ${gap.label}`}>
          <option value="">Choose staff…</option>
          {groups.map((g) => {
            const inGroup = gap.options.filter(([, group]) => group === g.key);
            if (!inGroup.length) return null;
            return (
              <optgroup key={g.key} label={g.label}>
                {inGroup.map(([id, , detail]) => (
                  <option key={id} value={id}>{people[id]}{detail && detail !== 'Free all day' ? ` · ${detail}` : ''}</option>
                ))}
              </optgroup>
            );
          })}
          {booked.length > 0 && (
            <optgroup label="Booked at this time">
              {booked.map(([id, n]) => <option key={id} value={id}>{n} (booked)</option>)}
            </optgroup>
          )}
        </select>
        <a className="cb-more" href={fullHref} title="More options for this shift" aria-label="More options for this shift">⋯</a>

        {choice && (
          <div className="cb-confirm">
            {isBooked && (
              <label className="cb-move"><input type="checkbox" name="move" value="yes" required /> Move {name.split(' ')[0]} from their other shift (it will need cover)</label>
            )}
            <button className="button accent small" type="submit" name="intent" value="save">Confirm {name.split(' ')[0]}</button>
            <button className="button secondary small" type="button" onClick={() => setChoice('')}>Cancel</button>
          </div>
        )}
      </form>
    </li>
  );
}
