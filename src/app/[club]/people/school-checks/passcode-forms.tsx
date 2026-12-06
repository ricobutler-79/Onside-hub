'use client';

import { useActionState } from 'react';
import { addSchool, resetPasscode, type PasscodeState } from './actions';

function NewPasscode({ state }: { state: PasscodeState }) {
  if (state.error) return <div className="flash error" role="alert"><span>{state.error}</span></div>;
  if (!state.passcode) return null;
  return (
    <div className="callout passcode-callout" role="status">
      <span>Passcode for <strong>{state.school}</strong></span>
      <code className="passcode">{state.passcode}</code>
      <small>Copy it now and give it to the school. It won’t be shown again. If it’s lost, make a new one.</small>
    </div>
  );
}

export function AddSchoolForm({ club }: { club: string }) {
  const [state, action, pending] = useActionState<PasscodeState, FormData>(addSchool, {});
  return (
    <form className="form panel-body" action={action}>
      <input type="hidden" name="club" value={club} />
      <NewPasscode state={state} />
      <label className="field">
        <span>School name</span>
        <input name="name" minLength={2} maxLength={120} required placeholder="e.g. Coten End Primary" />
      </label>
      <div className="button-row">
        <button className="button accent" type="submit" disabled={pending}>{pending ? 'Adding…' : 'Add school and make passcode'}</button>
      </div>
    </form>
  );
}

export function ResetPasscodeForm({ club, schoolId }: { club: string; schoolId: string }) {
  const [state, action, pending] = useActionState<PasscodeState, FormData>(resetPasscode, {});
  return (
    <form action={action}>
      <input type="hidden" name="club" value={club} />
      <input type="hidden" name="school_id" value={schoolId} />
      <NewPasscode state={state} />
      {!state.passcode && (
        <button className="button secondary small" type="submit" disabled={pending}>
          {pending ? 'Making…' : 'New passcode'}
        </button>
      )}
    </form>
  );
}
