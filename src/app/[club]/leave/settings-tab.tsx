// Leave year settings: the year itself, shutdown periods, school holidays and bank holidays.
import { Field, Panel, Pill } from '@/components/ui';
import { formatDate, formatRange } from '@/lib/labels';
import type { DateRange, LeaveYear } from '@/lib/types';
import {
  addBankHoliday,
  addDateRange,
  createLeaveYear,
  deleteBankHoliday,
  deleteDateRange,
  importBankHolidays,
  updateLeaveYear,
} from './actions';

function RangeList({
  kind,
  ranges,
  hidden,
}: {
  kind: 'closure' | 'school';
  ranges: DateRange[];
  hidden: React.ReactNode;
}) {
  return ranges.length === 0 ? (
    <p className="empty">None yet.</p>
  ) : (
    <table className="table">
      <tbody>
        {ranges.map((r) => (
          <tr key={r.id}>
            <td>
              {r.label}
              <small>{formatRange(r.starts_on, r.ends_on)}</small>
            </td>
            <td>{kind === 'closure' && <Pill tone={r.charged ? 'warn' : 'neutral'}>{r.charged ? 'From allowance' : 'Free'}</Pill>}</td>
            <td>
              <form action={deleteDateRange}>
                {hidden}
                <input type="hidden" name="kind" value={kind} />
                <input type="hidden" name="range_id" value={r.id} />
                <button className="button secondary small" type="submit">Remove</button>
              </form>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RangeForm({ kind, year, hidden }: { kind: 'closure' | 'school'; year: LeaveYear; hidden: React.ReactNode }) {
  return (
    <form className="form panel-body" action={addDateRange}>
      {hidden}
      <input type="hidden" name="kind" value={kind} />
      <Field label="Name"><input name="label" maxLength={80} placeholder={kind === 'closure' ? 'Christmas shutdown' : 'October half term'} required /></Field>
      <div className="form-row">
        <Field label="From"><input name="starts_on" type="date" min={year.starts_on} max={year.ends_on} required /></Field>
        <Field label="To"><input name="ends_on" type="date" min={year.starts_on} max={year.ends_on} required /></Field>
      </div>
      {kind === 'closure' && (
        <label className="checkbox">
          <input type="checkbox" name="charged" defaultChecked />
          <span>Take these days from everyone’s allowance</span>
        </label>
      )}
      <button className="button secondary small" type="submit">Add</button>
    </form>
  );
}

export function SettingsTab({
  clubSlug,
  year,
  closures,
  schoolHolidays,
  bankHolidays,
}: {
  clubSlug: string;
  year: LeaveYear | undefined;
  closures: DateRange[];
  schoolHolidays: DateRange[];
  bankHolidays: { day: string; label: string }[];
}) {
  const hidden = (
    <>
      <input type="hidden" name="club" value={clubSlug} />
      {year && <input type="hidden" name="year_id" value={year.id} />}
    </>
  );

  const newYear = (
    <Panel title={year ? 'Add another leave year' : 'Create your first leave year'}>
      <form className="form panel-body" action={createLeaveYear}>
        <input type="hidden" name="club" value={clubSlug} />
        <Field label="Starts on" hint="It runs for one year, e.g. 1 September to 31 August">
          <input name="starts_on" type="date" required />
        </Field>
        <div className="form-row">
          <Field label="Full-time allowance (days)" hint="Including bank holidays, e.g. 28">
            <input name="full_time_days" type="number" step="0.5" min={0} max={60} defaultValue={28} required />
          </Field>
          <Field label="Full-time week (days)">
            <input name="full_time_week" type="number" min={1} max={7} defaultValue={5} required />
          </Field>
        </div>
        <p className="small muted">Everyone from last year is added on the same days, with allowances pro rata. Part-time staff on rolled-up holiday pay still get an allowance to book time off against.</p>
        <button className="button accent small" type="submit">Create leave year</button>
      </form>
    </Panel>
  );
  if (!year) return newYear;

  return (
    <div className="grid-sidebar">
      <div>
        <Panel title="Shutdown periods" description="Days the club is shut, like Christmas. If taken from allowance, everyone’s balance goes down up front; no shifts are made on these days.">
          <RangeList kind="closure" ranges={closures} hidden={hidden} />
          <RangeForm kind="closure" year={year} hidden={hidden} />
        </Panel>
        <Panel title="School holidays" description="Term-time staff should book leave in these.">
          <RangeList kind="school" ranges={schoolHolidays} hidden={hidden} />
          <RangeForm kind="school" year={year} hidden={hidden} />
        </Panel>
      </div>
      <div>
        <Panel title="This leave year" description={formatRange(year.starts_on, year.ends_on)}>
          <form className="form panel-body" action={updateLeaveYear}>
            {hidden}
            <div className="form-row">
              <Field label="Full-time allowance"><input name="full_time_days" type="number" step="0.5" min={0} max={60} defaultValue={year.full_time_days} required /></Field>
              <Field label="Full-time week"><input name="full_time_week" type="number" min={1} max={7} defaultValue={year.full_time_week} required /></Field>
            </div>
            <button className="button secondary small" type="submit">Save</button>
          </form>
        </Panel>
        <Panel title="Bank holidays" description="Not counted as leave days.">
          <form className="button-row panel-body" action={importBankHolidays}>
            {hidden}
            <label className="visually-hidden" htmlFor="region">Region</label>
            <select id="region" name="region" defaultValue="england-and-wales">
              <option value="england-and-wales">England and Wales</option>
              <option value="scotland">Scotland</option>
              <option value="northern-ireland">Northern Ireland</option>
            </select>
            <button className="button accent small" type="submit">Import from GOV.UK</button>
          </form>
          {bankHolidays.length > 0 && (
            <table className="table">
              <tbody>
                {bankHolidays.map((b) => (
                  <tr key={b.day}>
                    <td>{b.label}<small>{formatDate(b.day)}</small></td>
                    <td>
                      <form action={deleteBankHoliday}>
                        {hidden}
                        <input type="hidden" name="day" value={b.day} />
                        <button className="button secondary small" type="submit">Remove</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <details className="inline-edit panel-body">
            <summary>Add one by hand</summary>
            <form className="form" action={addBankHoliday}>
              {hidden}
              <div className="form-row">
                <Field label="Date"><input name="day" type="date" min={year.starts_on} max={year.ends_on} required /></Field>
                <Field label="Name"><input name="label" maxLength={80} required /></Field>
              </div>
              <button className="button secondary small" type="submit">Add</button>
            </form>
          </details>
        </Panel>
        {newYear}
      </div>
    </div>
  );
}
