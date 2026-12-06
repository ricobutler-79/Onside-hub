// Requests tab: decisions waiting, who's off soon, and recording leave.
import { Field, Panel, Pill } from '@/components/ui';
import { formatDays, formatRange, leaveStatus } from '@/lib/labels';
import type { LeaveBalance, LeaveRequest, LeaveYear } from '@/lib/types';
import { cancelLeave, decideLeave, recordLeave } from './actions';

export function RequestsTab({
  clubSlug,
  year,
  names,
  requests,
  balances,
  today,
}: {
  clubSlug: string;
  year: LeaveYear;
  names: Map<string, string>;
  requests: LeaveRequest[];
  balances: LeaveBalance[];
  today: string;
}) {
  const hidden = (
    <>
      <input type="hidden" name="club" value={clubSlug} />
      <input type="hidden" name="year_id" value={year.id} />
    </>
  );
  const remaining = new Map(balances.map((b) => [b.staff_year_id, Number(b.remaining_days)]));
  const toDecide = requests.filter((r) => r.status === 'pending' || (r.status === 'approved' && r.cancel_requested));
  const upcoming = requests.filter((r) => r.status === 'approved' && r.ends_on >= today);

  return (
    <div className="grid-sidebar">
      <div>
        <Panel title={toDecide.length ? `${toDecide.length} to decide` : 'Nothing to decide'}>
          {toDecide.length === 0 ? (
            <p className="empty">No leave requests are waiting.</p>
          ) : (
            toDecide.map((r) => (
              <div className="reference" key={r.id}>
                <div className="button-row">
                  <strong>{names.get(r.person_id) ?? 'Unknown'}</strong>
                  <Pill tone={leaveStatus(r.status, r.cancel_requested).tone}>
                    {leaveStatus(r.status, r.cancel_requested).label}
                  </Pill>
                  {r.outside_school_holidays && <Pill tone="warn">Outside school holidays</Pill>}
                </div>
                <span className="small">
                  {formatRange(r.starts_on, r.ends_on)} · {formatDays(r.days)} ·{' '}
                  {formatDays(remaining.get(r.staff_year_id) ?? 0)} left before this
                </span>
                {r.reason && <span className="small muted">“{r.reason}”</span>}
                <form className="form" action={decideLeave}>
                  {hidden}
                  <input type="hidden" name="request_id" value={r.id} />
                  <Field label="Note to them (optional)">
                    <input name="note" maxLength={500} />
                  </Field>
                  <div className="button-row">
                    <button className="button accent small" name="decision" value="approve" type="submit">
                      {r.cancel_requested ? 'Agree to cancel' : 'Approve'}
                    </button>
                    <button className="button secondary small" name="decision" value="decline" type="submit">
                      {r.cancel_requested ? 'Keep the leave' : 'Decline'}
                    </button>
                  </div>
                </form>
              </div>
            ))
          )}
        </Panel>

        <Panel title="Who’s off" description="Approved leave from today.">
          {upcoming.length === 0 ? (
            <p className="empty">No one has approved leave coming up.</p>
          ) : (
            <table className="table">
              <tbody>
                {upcoming.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {names.get(r.person_id) ?? 'Unknown'}
                      <small>{formatRange(r.starts_on, r.ends_on)} · {formatDays(r.days)}</small>
                    </td>
                    <td>
                      <details className="inline-edit">
                        <summary>Cancel</summary>
                        <form className="form" action={cancelLeave}>
                          {hidden}
                          <input type="hidden" name="request_id" value={r.id} />
                          <Field label="Reason"><input name="note" minLength={3} maxLength={500} required /></Field>
                          <button className="button danger small" type="submit">Cancel this leave</button>
                        </form>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel title="Record leave" description="For leave agreed in person, or taken in the past.">
        {balances.length === 0 ? (
          <p className="empty">Set up staff allowances first.</p>
        ) : (
          <form className="form panel-body" action={recordLeave}>
            {hidden}
            <Field label="Person">
              <select name="staff_year_id" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {balances.map((b) => (
                  <option key={b.staff_year_id} value={b.staff_year_id}>{names.get(b.person_id) ?? 'Unknown'}</option>
                ))}
              </select>
            </Field>
            <div className="form-row">
              <Field label="First day"><input name="starts_on" type="date" min={year.starts_on} max={year.ends_on} required /></Field>
              <Field label="Last day"><input name="ends_on" type="date" min={year.starts_on} max={year.ends_on} required /></Field>
            </div>
            <Field label="Note (optional)"><input name="reason" maxLength={500} /></Field>
            <button className="button accent small" type="submit">Record and approve</button>
          </form>
        )}
      </Panel>
    </div>
  );
}
