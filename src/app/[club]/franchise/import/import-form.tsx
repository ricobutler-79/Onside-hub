'use client';

// The import form keeps what was pasted if the exports need fixing, so nobody
// has to copy two large tables again.
import { useActionState } from 'react';
import { importSales, type ImportState } from '../actions';

type Option = { id: string; label: string };

export function ImportForm({
  club,
  settings,
  month,
  settingId,
}: {
  club: string;
  settings: Option[];
  month: string;
  settingId?: string;
}) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importSales, {});
  const v = state.values;

  return (
    <form className="form panel-body" action={action}>
      <input type="hidden" name="club" value={club} />
      {state.error && (
        <div className="flash error" role="alert">
          <span>{state.error}</span>
        </div>
      )}
      <div className="form-row">
        <label className="field">
          <span>Setting</span>
          <select name="setting_id" defaultValue={v?.setting_id ?? settingId ?? ''} required>
            <option value="" disabled>Choose…</option>
            {settings.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Month</span>
          <input name="month" type="month" defaultValue={v?.month ?? month} required />
        </label>
      </div>
      <label className="field">
        <span>1. Orders table</span>
        <textarea className="template-body" name="orders" defaultValue={v?.orders} required
          placeholder={'Booking ref  Name  Total  Discount  Payment type  Cancelled  refunded  Created\n103  ...'} />
        <small>On the booking website, open the setting’s orders for the month and copy the whole table, including the headings.</small>
      </label>
      <label className="field">
        <span>2. Monthly transactions</span>
        <textarea className="template-body" name="ledger" defaultValue={v?.ledger} required
          placeholder={'Date  Order  Reference  Payment  Name  In  Out\n...\nSum  £…  -£…\nTotal  £…'} />
        <small>Copy every row and the Sum and Total lines. The rows are checked against those totals.</small>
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
