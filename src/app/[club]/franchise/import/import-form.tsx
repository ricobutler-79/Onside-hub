'use client';

// One paste: the monthly transactions table for the setting chosen on the page. The form
// keeps what was pasted if the export needs fixing, so nobody copies it twice.
import { useActionState } from 'react';
import { importSales, type ImportState } from '../actions';

export function ImportForm({ club, settingId, month, monthLabel }: { club: string; settingId: string; month: string; monthLabel: string }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importSales, {});
  const v = state.values;

  return (
    // A new key after each try, so the paste comes back as it was.
    <form className="form panel-body" action={action} key={state.attempt ?? 0}>
      <input type="hidden" name="club" value={club} />
      {state.error && (
        <div className="flash error" role="alert">
          <span>{state.error}</span>
        </div>
      )}
      <input type="hidden" name="setting_id" value={settingId} />
      <input type="hidden" name="month" value={month} />
      <label className="field">
        <span>Monthly transactions for {monthLabel}</span>
        <textarea className="template-body" name="transactions" defaultValue={v?.transactions} required
          placeholder={'Date  Order  Order date  Reference  Payment  Name  In  Out\n623  01-11-2026  307  …  Stripe  …  83.5\n…\nSum  £…  -£…\nTotal  £…'} />
        <small>
          On the booking website, open the setting’s monthly transactions, select the whole table from the headings down to
          the Total line, copy and paste it here. The other booking system’s numbered list works too: copy from row 1 down to
          the figure under Totals. As a back-up, you can paste the orders table instead (Booking ref, Name, Total … Created). The dates must be in {monthLabel}.
        </small>
      </label>
      <label className="checkbox">
        <input type="checkbox" name="replace" />
        <span>Replace {monthLabel} if it has already been imported</span>
      </label>
      <div className="button-row">
        <button className="button accent" type="submit" disabled={pending}>
          {pending ? 'Checking…' : `Check and import ${monthLabel}`}
        </button>
      </div>
    </form>
  );
}
