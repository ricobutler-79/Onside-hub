'use client';

import { useActionState } from 'react';
import { importReport, type PulseImportState } from '../actions';

type Option = { id: string; name: string };

/** Paste → Check (shows what was read) → Save. Keeps the paste if something needs fixing. */
export function PulseImportForm({ club, sites, week, siteId }: { club: string; sites: Option[]; week: string; siteId?: string }) {
  const [state, action, pending] = useActionState<PulseImportState, FormData>(importReport, {});
  const v = state.values;
  const p = state.preview;
  const pounds = (pence: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(pence / 100);

  return (
    <form className="form panel-body" action={action}>
      <input type="hidden" name="club" value={club} />
      {state.error && <div className="flash error" role="alert"><span>{state.error}</span></div>}
      <div className="form-row">
        <label className="field">
          <span>Site</span>
          {/* Keyed on the answer: after Check or Save the form resets, and without a fresh element
              the list fell back to the setting the page opened with, not the one chosen. */}
          <select key={`${v?.site_id ?? ''}|${p?.week ?? ''}|${state.error ?? ''}`} name="site_id" defaultValue={v?.site_id ?? siteId ?? ''} required>
            <option value="" disabled>Choose…</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Week commencing (Monday)</span>
          <input name="week" type="date" defaultValue={v?.week ?? week} required />
        </label>
      </div>
      <label className="field">
        <span>Weekly report</span>
        <textarea className="template-body" name="raw" defaultValue={v?.raw} required
          placeholder={'Activity  Mon  Tue  Wed  Thu  Fri  Total\nBreakfast Club  24/30  …  £360'} />
        <small>Copy the whole activity table from the booking website, including the totals row if there is one.</small>
      </label>
      <label className="field">
        <span>Manager notes (optional)</span>
        <textarea name="notes" defaultValue={v?.notes} maxLength={4000} />
      </label>

      {p && (
        <div className="callout">
          <strong>{p.siteName} · w/c {new Date(`${p.week}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</strong>
          <br />Read {p.activities} activities · {p.bookings} bookings · {pounds(p.grossPence)}
          {[...p.adjustments, ...p.warnings].length > 0 && (
            <ul className="blockers">
              {p.adjustments.map((a) => <li key={a}>{a}</li>)}
              {p.warnings.map((w) => <li key={w}><strong>Check:</strong> {w}</li>)}
            </ul>
          )}
        </div>
      )}
      {p && <input type="hidden" name="checked_site" value={p.siteId} />}
      {p && <input type="hidden" name="checked_week" value={p.week} />}
      {p?.replaces && (
        <p className="callout warn">
          <input type="hidden" name="replace" value="on" />
          <strong>{p.siteName} already has a report for this week.</strong> Saving replaces it with the figures above. Nothing is added together.
        </p>
      )}
      <div className="button-row">
        <button className="button secondary" type="submit" name="intent" value="check" disabled={pending}>
          {pending ? 'Reading…' : 'Check'}
        </button>
        {p && (
          <button className="button accent" type="submit" name="intent" value="save" disabled={pending}>{p.replaces ? `Replace ${p.siteName}’s report` : `Save for ${p.siteName}`}</button>
        )}
      </div>
    </form>
  );
}
