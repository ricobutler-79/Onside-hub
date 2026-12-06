import { ApplicantShell } from '@/components/applicant-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { formatDays, formatRange, leaveStatus, workingDaysLabel } from '@/lib/labels';
import type { DateRange, LeaveBalance, LeaveRequest } from '@/lib/types';
import { requestLeave, withdrawLeave } from '../actions';

export const metadata = { title: 'Annual leave' };

export default async function MyLeavePage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  const today = new Date().toISOString().slice(0, 10);

  // Row level security limits all of these to the signed-in person and their club.
  const { data: balanceRows } = await supabase
    .from('leave_balances')
    .select('*')
    .gte('ends_on', today)
    .order('starts_on');
  const balances = (balanceRows ?? []) as LeaveBalance[];
  const current = balances[0];

  const [requestsResult, schoolResult, closuresResult] = current
    ? await Promise.all([
        supabase.from('leave_requests').select('*').eq('staff_year_id', current.staff_year_id).order('starts_on', { ascending: false }),
        supabase.from('school_holidays').select('*').eq('leave_year_id', current.leave_year_id).gte('ends_on', today).order('starts_on'),
        supabase.from('leave_closures').select('*').eq('leave_year_id', current.leave_year_id).gte('ends_on', today).order('starts_on'),
      ])
    : [];
  const requests = (requestsResult?.data ?? []) as LeaveRequest[];
  const school = (schoolResult?.data ?? []) as DateRange[];
  const closures = (closuresResult?.data ?? []) as DateRange[];

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <PageHeading eyebrow="Onside portal" title="Annual leave" />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {!current ? (
        <Panel title="Not set up yet">
          <p className="empty">Your leave allowance hasn’t been set up. Please ask HR.</p>
        </Panel>
      ) : (
        <>
          <div className="stat-row spaced">
            <div className="stat"><span>Left to book</span><strong>{formatDays(current.remaining_days)}</strong></div>
            <div className="stat"><span>Waiting for approval</span><strong>{formatDays(current.pending_days)}</strong></div>
            <div className="stat"><span>Approved</span><strong>{formatDays(current.approved_days)}</strong></div>
            <div className="stat">
              <span>Allowance</span>
              <strong>{formatDays(Number(current.allowance_days) + Number(current.carried_over))}</strong>
              <small>{formatDays(current.closure_days)} used by club closures</small>
            </div>
          </div>

          <Panel
            title="Request leave"
            description={`Leave year ${formatRange(current.starts_on, current.ends_on)} · you work ${workingDaysLabel(current.working_days)}`}
          >
            <form className="form panel-body" action={requestLeave}>
              <input type="hidden" name="staff_year_id" value={current.staff_year_id} />
              {current.term_time_only && (
                <p className="callout warn">
                  Please book leave in school holidays. Other dates need exceptional approval.
                </p>
              )}
              <div className="form-row">
                <Field label="First day"><input name="starts_on" type="date" min={today} max={current.ends_on} required /></Field>
                <Field label="Last day"><input name="ends_on" type="date" min={today} max={current.ends_on} required /></Field>
              </div>
              <Field label="Note for HR (optional)"><input name="reason" maxLength={500} /></Field>
              <p className="small muted">Only your working days are counted. Bank holidays and club closures aren’t.</p>
              <div className="button-row"><button className="button primary" type="submit">Request leave</button></div>
            </form>
          </Panel>

          <Panel title="Your requests">
            {requests.length === 0 ? (
              <p className="empty">No requests yet.</p>
            ) : (
              <table className="table">
                <tbody>
                  {requests.map((r) => {
                    const status = leaveStatus(r.status, r.cancel_requested);
                    const canChange = r.status === 'pending' || (r.status === 'approved' && !r.cancel_requested && r.starts_on > today);
                    return (
                      <tr key={r.id}>
                        <td>
                          {formatRange(r.starts_on, r.ends_on)}
                          <small>
                            {formatDays(r.days)}
                            {r.outside_school_holidays && ' · outside school holidays'}
                            {r.decision_note && ` · HR: ${r.decision_note}`}
                          </small>
                        </td>
                        <td><Pill tone={status.tone}>{status.label}</Pill></td>
                        <td>
                          {canChange && (
                            <form action={withdrawLeave}>
                              <input type="hidden" name="request_id" value={r.id} />
                              <button className="button secondary small" type="submit">
                                {r.status === 'pending' ? 'Withdraw' : 'Ask to cancel'}
                              </button>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Panel>

          {(school.length > 0 || closures.length > 0) && (
            <Panel title="Dates to know">
              <table className="table">
                <tbody>
                  {closures.map((c) => (
                    <tr key={c.id}><td>{c.label}<small>Club closed{c.charged ? ' · taken from your allowance' : ''}</small></td><td>{formatRange(c.starts_on, c.ends_on)}</td></tr>
                  ))}
                  {school.map((h) => (
                    <tr key={h.id}><td>{h.label}<small>School holiday</small></td><td>{formatRange(h.starts_on, h.ends_on)}</td></tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </>
      )}
    </ApplicantShell>
  );
}
