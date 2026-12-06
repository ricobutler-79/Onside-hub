'use client';

import { useActionState } from 'react';
import { CircleAlert, ShieldCheck, UserRound } from 'lucide-react';
import { checkStaffId, type StaffCheckState } from './actions';

const month = (value: string) =>
  new Date(`${value}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const time = (value: string) =>
  new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** Passcode + DBS number → the result. Nothing is fetched except through the server action. */
export function StaffCheckForm({ club }: { club: string }) {
  const [state, action, pending] = useActionState<StaffCheckState, FormData>(checkStaffId, {});
  const r = state.result;

  return (
    <>
      <form className="form panel-body" action={action} key={r && 'checkedAt' in r ? r.checkedAt : 'form'}>
        <input type="hidden" name="club" value={club} />
        {state.error && <div className="flash error" role="alert"><span>{state.error}</span></div>}
        <div className="form-row">
          <label className="field">
            <span>School passcode</span>
            <input name="passcode" defaultValue={state.passcode} autoComplete="off" autoCapitalize="characters"
              spellCheck={false} placeholder="ABCDE-FGHJK" maxLength={30} required />
            <small>The passcode Onside gave your school.</small>
          </label>
          <label className="field">
            <span>DBS certificate number</span>
            <input name="dbs" inputMode="numeric" autoComplete="off" placeholder="12 digits" maxLength={30} required />
            <small>Printed at the top right of the visitor’s DBS certificate.</small>
          </label>
        </div>
        <div className="button-row">
          <button className="button danger" type="submit" disabled={pending}>{pending ? 'Checking…' : 'Check'}</button>
        </div>
      </form>

      {r?.kind === 'bad_passcode' && (
        <div className="check-result is-bad" role="alert">
          <CircleAlert size={26} aria-hidden="true" />
          <div><strong>That passcode isn’t right</strong><span>Check it and try again, or call the Onside office.</span></div>
        </div>
      )}
      {r?.kind === 'too_many' && (
        <div className="check-result is-bad" role="alert">
          <CircleAlert size={26} aria-hidden="true" />
          <div><strong>Too many tries</strong><span>Please wait 15 minutes, or call the Onside office.</span></div>
        </div>
      )}
      {r?.kind === 'no_match' && (
        <div className="check-result is-bad" role="alert">
          <CircleAlert size={26} aria-hidden="true" />
          <div>
            <strong>No Onside staff member has that DBS number</strong>
            <span>Check the number with the visitor. Don’t let them start until the Onside office has confirmed who they are.</span>
          </div>
        </div>
      )}
      {r?.kind === 'match' && (
        <div className={`check-result ${r.current && r.cleared ? 'is-good' : 'is-bad'}`} role="status">
          {r.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="id-photo" src={r.photo} alt={`Photo of ${r.name}`} width={120} height={150} />
          ) : (
            <span className="id-photo is-empty" aria-label="No photo on record"><UserRound size={44} aria-hidden="true" /></span>
          )}
          <div>
            <span className="check-who">{r.name}</span>
            <span>{[r.jobTitle, r.club, r.setting].filter(Boolean).join(' · ')}</span>
            <strong className="check-verdict">
              {r.current && r.cleared ? <ShieldCheck size={22} aria-hidden="true" /> : <CircleAlert size={22} aria-hidden="true" />}
              {!r.current
                ? 'Not currently working for Onside'
                : r.cleared ? 'Cleared to work with children' : 'Not cleared to work yet'}
            </strong>
            <span>
              {r.current && r.cleared
                ? `Enhanced DBS checked${r.dbsMonth ? ` ${month(r.dbsMonth)}` : ''}. ID and right to work checked.`
                : 'Please don’t let them start. Call the Onside office.'}
            </span>
            <small className="muted">
              Checked by {r.school} at {time(r.checkedAt)}. Make sure the photo matches the person in front of you.
            </small>
          </div>
        </div>
      )}
    </>
  );
}
