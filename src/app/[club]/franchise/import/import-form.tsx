'use client';

// One paste: the monthly transactions table for one setting. The form keeps what
// was pasted (and the setting) if the export needs fixing, so nobody copies it twice.
import { useActionState } from 'react';
import { importSales, type ImportState } from '../actions';

type Option = { id: string; label: string };

export function ImportForm({ club, settings, settingId }: { club: string; settings: Option[]; settingId?: string }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importSales, {});
  const v = state.values;

  return (
    // A new key after each try, so the setting and the paste come back as they were.
    <form className="form panel-body" action={action} key={state.attempt ?? 0}>
      <input type="hidden" name="club" value={club} />
      {state.error && (
        <div className="flash error" role="alert">
          <span>{state.error}</span>
        </div>
      )}
      <label className="field">
        <span>Setting</span>
        <select name="setting_id" defaultValue={v?.setting_id ?? settingId ?? ''} required>
          <option value="" disabled>Choose…</option>
          {settings.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="field">
        <span>Monthly transactions</span>
        <textarea className="template-body" name="transactions" defaultValue={v?.transactions} required
          placeholder={'Date  Order  Order date  Reference  Payment  Name  In  Out\n623  01-11-2026  307  …  Stripe  …  83.5\n…\nSum  £…  -£…\nTotal  £…'} />
        <small>
          On the booking website, open the setting’s monthly transactions, select the whole table from the headings down to
          the Total line, copy and paste it here. The other booking system’s numbered list works too: copy from row 1 down to
          the figure under Totals. As a back-up, you can paste the orders table instead (Booking ref, Name, Total … Created). The month is read from the dates.
        </small>
      </label>
      <label className="checkbox">
        <input type="checkbox" name="replace" />
        <span>Replace this month if it has already been imported</span>
      </label>
      <div className="button-row">
        <button className="button accent" type="submit" disabled={pending}>
          {pending ? 'Checking…' : 'Check and import'}
        </button>
      </div>
    </form>
  );
}
