'use client';

import { useState, type ReactNode } from 'react';

export type CoverOption = { id: string; name: string; detail: string; group: string };

/**
 * Who covers a gap on the rota: the staff who are free, grouped, then anyone else. Nothing is
 * saved until the confirm button, which says exactly who goes on which shift. Choosing sets
 * the form's person_id; the server action still checks everything (and refuses double-bookings).
 */
export function CoverChooser({ options, others, groups, shift, children }: {
  options: CoverOption[];
  others: { id: string; name: string }[];
  groups: { key: string; label: string }[];
  shift: string;
  children?: ReactNode;
}) {
  const [choice, setChoice] = useState('');
  const [more, setMore] = useState(false);
  const all = [...options, ...others.map((o) => ({ ...o, detail: '', group: 'other' }))];
  const chosen = all.find((o) => o.id === choice);
  const LIMIT = 4;

  return (
    <div className="cc">
      <input type="hidden" name="person_id" value={choice} />
      <fieldset className="cc-list">
        <legend>Who’s free</legend>
        {options.length === 0 && <p className="cc-none">Nobody is free at this time. Choose someone below, then open More options and switch on “Move them here”.</p>}
        {groups.map((g) => {
          const inGroup = options.filter((o) => o.group === g.key);
          if (!inGroup.length) return null;
          const shown = more ? inGroup : inGroup.slice(0, LIMIT);
          return (
            <div key={g.key} className={`cc-group is-${g.key}`}>
              <small>{g.label}</small>
              {shown.map((o) => (
                <label key={o.id} className="cc-row">
                  <input type="radio" name="cover_pick" value={o.id} checked={choice === o.id} onChange={() => setChoice(o.id)} />
                  <span className="cc-name">{o.name}</span>
                  <span className="cc-detail">{o.detail}</span>
                </label>
              ))}
            </div>
          );
        })}
        {!more && groups.some((g) => options.filter((o) => o.group === g.key).length > LIMIT) && (
          <button type="button" className="cc-more" onClick={() => setMore(true)}>
            Show everyone who’s free ({options.length})
          </button>
        )}
      </fieldset>

      <label className="cc-other">
        <span>Someone else</span>
        <select value={options.some((o) => o.id === choice) ? '' : choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Choose from all staff…</option>
          {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>

      {children}

      <div className="cc-confirm">
        <p aria-live="polite">
          {chosen ? <>Put <strong>{chosen.name}</strong> on {shift}</> : <>Choose who covers {shift}</>}
        </p>
        <button className="button accent" type="submit" name="intent" value="save" disabled={!chosen}>
          {chosen ? `Confirm ${chosen.name.split(' ')[0]}` : 'Choose someone'}
        </button>
      </div>
    </div>
  );
}
