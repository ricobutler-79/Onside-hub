// Staff allowances tab: everyone's balance for the year, and setting allowances.
import { Field, Panel, Pill } from '@/components/ui';
import { formatDays, weekdayNames, workingDaysLabel } from '@/lib/labels';
import type { LeaveBalance, LeaveYear, Person } from '@/lib/types';
import { copyAllowances, saveStaffYear } from './actions';

function AllowanceFields({ year, balance }: { year: LeaveYear; balance?: LeaveBalance }) {
  return (
    <>
      <div className="field">
        <span>Days they work</span>
        <div className="button-row">
          {weekdayNames.map((name, i) => (
            <label key={name} className="checkbox">
              <input type="checkbox" name="working_days" value={i + 1}
                defaultChecked={balance ? balance.working_days.includes(i + 1) : i < 5} />
              <span>{name}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="form-row">
        <Field label="Allowance (days)" hint={`Leave blank for pro rata of ${year.full_time_days} days`}>
          <input name="allowance_days" type="number" step="0.5" min={0} max={60} defaultValue={balance?.allowance_days} />
        </Field>
        <Field label="Carried over (days)" hint="Negative if they borrowed">
          <input name="carried_over" type="number" step="0.5" min={-30} max={30} defaultValue={balance?.carried_over ?? 0} />
        </Field>
      </div>
      <label className="checkbox">
        <input type="checkbox" name="term_time_only" defaultChecked={balance?.term_time_only} />
        <span>Term-time only: leave should be in school holidays (other dates are flagged for exceptional approval)</span>
      </label>
    </>
  );
}

export function AllowancesTab({
  clubSlug,
  year,
  names,
  people,
  balances,
}: {
  clubSlug: string;
  year: LeaveYear;
  names: Map<string, string>;
  people: Pick<Person, 'id' | 'first_name' | 'last_name' | 'status'>[];
  balances: LeaveBalance[];
}) {
  const hidden = (
    <>
      <input type="hidden" name="club" value={clubSlug} />
      <input type="hidden" name="year_id" value={year.id} />
    </>
  );
  const withAllowance = new Set(balances.map((b) => b.person_id));
  const sorted = [...balances].sort((a, b) => (names.get(a.person_id) ?? '').localeCompare(names.get(b.person_id) ?? ''));
  const missing = people.filter((p) => p.status === 'active' && !withAllowance.has(p.id));

  return (
    <div className="grid-sidebar">
      <Panel title={`${balances.length} staff`} description="Balance = allowance + carried over − closure days − approved leave.">
        {balances.length === 0 ? (
          <p className="empty">No allowances yet. Add staff on the right.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr><th>Person</th><th>Allowance</th><th>Closures</th><th>Approved</th><th>Waiting</th><th>Left</th></tr>
              </thead>
              <tbody>
                {sorted.map((b) => (
                  <tr key={b.staff_year_id}>
                    <td>
                      {names.get(b.person_id) ?? 'Unknown'}
                      <small>
                        {workingDaysLabel(b.working_days)}
                        {b.term_time_only && ' · term time'}
                      </small>
                      <details className="inline-edit">
                        <summary>Edit</summary>
                        <form className="form" action={saveStaffYear}>
                          {hidden}
                          <input type="hidden" name="person_id" value={b.person_id} />
                          <input type="hidden" name="staff_year_id" value={b.staff_year_id} />
                          <AllowanceFields year={year} balance={b} />
                          <button className="button accent small" type="submit">Save</button>
                        </form>
                      </details>
                    </td>
                    <td>
                      {formatDays(b.allowance_days)}
                      {Number(b.carried_over) !== 0 && <small>{Number(b.carried_over) > 0 ? '+' : ''}{b.carried_over} carried</small>}
                    </td>
                    <td>{formatDays(b.closure_days)}</td>
                    <td>{formatDays(b.approved_days)}</td>
                    <td>{b.pending_days ? formatDays(b.pending_days) : '—'}</td>
                    <td>
                      <Pill tone={Number(b.remaining_days) < 0 ? 'bad' : 'good'}>{formatDays(b.remaining_days)}</Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Add someone" description={missing.length ? `${missing.length} active staff without an allowance this year.` : undefined}>
        {missing.length === 0 ? (
          <p className="empty">Every active member of staff has an allowance.</p>
        ) : (
          <>
          <form className="button-row panel-body" action={copyAllowances}>
            {hidden}
            <button className="button secondary small" type="submit">Copy last year’s staff</button>
            <small className="muted">Same days and term-time setting; allowance pro rata.</small>
          </form>
          <form className="form panel-body" action={saveStaffYear}>
            {hidden}
            <Field label="Person">
              <select name="person_id" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {missing.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
              </select>
            </Field>
            <AllowanceFields year={year} />
            <button className="button accent small" type="submit">Add allowance</button>
          </form>
          </>
        )}
      </Panel>
    </div>
  );
}
