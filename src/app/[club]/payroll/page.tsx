import Link from 'next/link';
import { Check, ChevronLeft, ChevronRight, Download, Settings2 } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatBasisPoints, formatDate, formatDateTime, formatMonth, formatPounds } from '@/lib/labels';
import { PERIOD, durationText, lastEndedPeriod, movePeriod, periodRange, timeText } from '@/lib/rota';
import type { HolidayPayLine, PayrollLineRow } from '@/lib/types';
import { clearPay, confirmAllAsRostered, confirmPay, excludePay, handOver, reopenPeriod } from './actions';

export const metadata = { title: 'Payroll' };

type Handover = { id: string; line_count: number; total_pence: number; csv_sha256: string; handed_over_at: string };

export default async function PayrollPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const requested = param(query.period);
  const period = requested && PERIOD.test(requested) ? requested : lastEndedPeriod();
  const { start, end } = periodRange(period);
  const today = new Date().toISOString().slice(0, 10);

  const [linesResult, handoverResult, holidayResult] = await Promise.all([
    supabase.from('payroll_lines').select('*').eq('org_id', club.id).eq('period', period)
      .order('person_name').order('shift_date').order('starts_at'),
    supabase.from('payroll_handovers').select('id, line_count, total_pence, csv_sha256, handed_over_at')
      .eq('org_id', club.id).eq('period', period).is('reopened_at', null).maybeSingle(),
    supabase.from('holiday_pay_lines').select('*').eq('org_id', club.id).eq('period', period)
      .order('person_name').order('from_period'),
  ]);
  const holiday = (holidayResult.data ?? []) as HolidayPayLine[];
  const holidayPence = holiday.reduce((n, h) => n + Number(h.holiday_pence), 0);
  const lines = (linesResult.data ?? []) as PayrollLineRow[];
  const handover = handoverResult.data as Handover | null;
  const locked = !!handover;
  const ended = end < today;
  const toReview = lines.filter((l) => !l.decision && l.shift_date <= today);
  const noRate = toReview.filter((l) => !l.basis).length;
  const confirmed = lines.filter((l) => l.decision === 'confirmed');
  const confirmedPence = confirmed.reduce((n, l) => n + Number(l.amount_pence ?? 0), 0);
  const excluded = lines.filter((l) => l.decision === 'excluded');
  const upcoming = lines.filter((l) => !l.decision && l.shift_date > today);

  // Where this period has got to, and which shifts to list.
  const stepNow = locked ? 3 : ended && toReview.length === 0 && lines.length > 0 ? 2 : 1;
  const STEPS = ['Confirm shifts', 'Hand over', 'Download the file'];
  const FILTERS = [
    { key: 'review', label: 'To review', rows: toReview },
    { key: 'confirmed', label: 'Confirmed', rows: confirmed },
    { key: 'excluded', label: 'Left out', rows: excluded },
    { key: 'upcoming', label: 'Not worked yet', rows: upcoming },
    { key: 'all', label: 'All', rows: lines },
  ];
  const wanted = FILTERS.some((f) => f.key === param(query.show)) ? param(query.show) : toReview.length > 0 ? 'review' : 'all';
  const shown = FILTERS.find((f) => f.key === wanted)?.rows ?? lines;

  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="period" value={period} />
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="payroll">
      <PageHeading eyebrow="Finance" title={`Payroll · ${formatMonth(period)}`}
        description={`Shifts worked ${formatDate(start)} to ${formatDate(end)}.`}>
        <Link className="button secondary" href={`?period=${movePeriod(period, -1)}`} aria-label="Previous pay period"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`?period=${movePeriod(period, 1)}`} aria-label="Next pay period"><ChevronRight size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`/${club.slug}/payroll/setup`}><Settings2 size={16} aria-hidden="true" /> Pay rates &amp; new starters</Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="stat-row spaced">
        <div className="stat"><span>Confirmed pay</span><strong>{formatPounds(confirmedPence)}</strong><small>Hourly staff; salaries are paid as usual</small></div>
        <div className="stat"><span>Holiday pay</span><strong>{formatPounds(holidayPence)}</strong><small>Paid this period, on top</small></div>
        <div className="stat"><span>To review</span><strong>{toReview.length}</strong>{noRate > 0 && <small>{noRate} without a pay rate</small>}</div>
        <div className="stat"><span>Confirmed</span><strong>{confirmed.length}</strong></div>
      </div>

      <div className="stepper" role="group" aria-label="Progress for this pay period">
        {STEPS.map((label, i) => (
          <span key={label} className={`stepper-step ${i + 1 < stepNow || locked ? 'is-done' : i + 1 === stepNow ? 'is-current' : ''}`}
            aria-current={i + 1 === stepNow && !locked ? 'step' : undefined}>
            <span className="stepper-dot">{i + 1 < stepNow || locked ? <Check size={14} aria-hidden="true" /> : i + 1}</span>
            {label}
            {i === 0 && toReview.length > 0 && <span className="stepper-count">{toReview.length} to review</span>}
          </span>
        ))}
      </div>

      <Panel title={locked ? 'Handed over' : 'Hand over to payroll'}>
        <div className="panel-body form">
          {locked ? (
            <>
              <p>
                Handed over {formatDateTime(handover.handed_over_at)}: {handover.line_count} shifts, {formatPounds(handover.total_pence)}.
                <small className="muted"> File fingerprint {handover.csv_sha256.slice(0, 12)}…</small>
              </p>
              <div className="button-row">
                <a className="button primary" href={`/${club.slug}/payroll/export?period=${period}`}><Download size={16} aria-hidden="true" /> Download file</a>
              </div>
              {role === 'owner' && (
                <details className="inline-edit">
                  <summary>Reopen this period</summary>
                  <form className="form" action={reopenPeriod}>
                    {hidden}
                    <input type="hidden" name="handover_id" value={handover.id} />
                    <Field label="Why?"><input name="reason" minLength={5} maxLength={500} required /></Field>
                    <button className="button secondary small" type="submit">Reopen</button>
                  </form>
                </details>
              )}
            </>
          ) : !ended ? (
            <p className="small">This period ends on {formatDate(end)}. You can confirm shifts as they happen and hand over once it has ended.</p>
          ) : toReview.length > 0 ? (
            <>
              <p className="small">Confirm or leave out every worked shift before handing over.</p>
              <form className="button-row" action={confirmAllAsRostered}>
                {hidden}
                <button className="button secondary" type="submit">Confirm all {toReview.length - noRate} as rostered</button>
              </form>
            </>
          ) : (
            <form className="button-row" action={handOver}>
              {hidden}
              <button className="button primary" type="submit">Hand over and lock {formatMonth(period)}</button>
              <span className="small muted">You’ll then download the file to send to your payroll provider.</span>
            </form>
          )}
        </div>
      </Panel>

      {holiday.length > 0 && (
        <Panel title="Holiday pay this period" description="Worked out on confirmed shifts and added to the handover file.">
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Who</th><th>From shifts in</th><th>Earnings</th><th>Holiday pay</th></tr></thead>
              <tbody>
                {holiday.map((h) => (
                  <tr key={`${h.person_id}-${h.method}`}>
                    <td>
                      <strong>{h.person_name}</strong>
                      <small>{h.method === 'termly' ? 'Built up, paid termly' : 'Rolled up'} · {formatBasisPoints(h.rate_bp)}</small>
                    </td>
                    <td>{h.from_period === h.to_period ? formatMonth(h.from_period) : `${formatMonth(h.from_period)} to ${formatMonth(h.to_period)}`}
                      <small>{h.shift_count} shift{h.shift_count === 1 ? '' : 's'}</small></td>
                    <td>{formatPounds(h.earnings_pence)}</td>
                    <td><strong>{formatPounds(h.holiday_pence)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title="Shifts">
        {lines.length > 0 && (
          <div className="filter-bar">
            <div className="chips scroll" role="group" aria-label="Filter shifts">
              {FILTERS.map((f) => (
                <Link key={f.key} className="chip" href={`?period=${period}&show=${f.key}`} aria-current={f.key === wanted ? 'true' : undefined}>
                  {f.label} · {f.rows.length}
                </Link>
              ))}
            </div>
          </div>
        )}
        {lines.length === 0 ? (
          <p className="empty">No rostered shifts in this period.</p>
        ) : shown.length === 0 ? (
          <p className="empty">Nothing here.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Who and when</th><th>Rostered</th><th>Pay</th><th>Decision</th></tr></thead>
              <tbody>
                {shown.map((l) => (
                  <tr key={l.shift_id}>
                    <td>
                      <strong>{l.person_name}</strong>
                      <small>{formatDate(l.shift_date)} · {timeText(l.starts_at)}–{timeText(l.ends_at)} · {l.label} · {l.site_name}</small>
                    </td>
                    <td>
                      {durationText(l.scheduled_minutes)}
                      {l.scheduled_break > 0 && <small>after a {l.scheduled_break}-minute break</small>}
                    </td>
                    <td>
                      {l.decision === 'confirmed'
                        ? (l.amount_pence == null ? 'Salaried' : formatPounds(l.amount_pence))
                        : !l.basis ? <Link href={`/${club.slug}/payroll/setup`}><Pill tone="warn">No pay rate</Pill></Link>
                        : l.basis === 'salary' ? 'Salaried'
                        : <span className="muted">{formatPounds(l.scheduled_pence)}</span>}
                    </td>
                    <td>
                      {l.decision ? (
                        <div className="button-row">
                          <Pill tone={l.decision === 'confirmed' ? 'good' : 'neutral'}>
                            {l.decision === 'confirmed' ? `Confirmed · ${durationText((l.worked_minutes ?? 0) - (l.break_minutes ?? 0))}` : 'Left out'}
                          </Pill>
                          {l.reason && <small>{l.reason}</small>}
                          {!locked && (
                            <form action={clearPay}>
                              {hidden}
                              <input type="hidden" name="shift_id" value={l.shift_id} />
                              <button className="button secondary small" type="submit">Undo</button>
                            </form>
                          )}
                        </div>
                      ) : l.shift_date > today ? (
                        <span className="muted small">Not worked yet</span>
                      ) : locked ? null : (
                        <>
                          <form className="button-row" action={confirmPay}>
                            {hidden}
                            <input type="hidden" name="shift_id" value={l.shift_id} />
                            <input type="hidden" name="worked" value={l.scheduled_minutes + l.scheduled_break} />
                            <input type="hidden" name="break" value={l.scheduled_break} />
                            <button className="button secondary small" type="submit" disabled={!l.basis}>Confirm as rostered</button>
                          </form>
                          <details className="inline-edit">
                            <summary>Different hours or not worked</summary>
                            <form className="form" action={confirmPay}>
                              {hidden}
                              <input type="hidden" name="shift_id" value={l.shift_id} />
                              <div className="form-row">
                                <Field label="Minutes at work"><input name="worked" type="number" min={1} max={1440} defaultValue={l.scheduled_minutes + l.scheduled_break} required /></Field>
                                <Field label="Unpaid break"><input name="break" type="number" min={0} max={1440} defaultValue={l.scheduled_break} required /></Field>
                              </div>
                              <Field label="Why it differs"><input name="reason" maxLength={500} /></Field>
                              <button className="button secondary small" type="submit" disabled={!l.basis}>Confirm these hours</button>
                            </form>
                            <form className="form spaced-top" action={excludePay}>
                              {hidden}
                              <input type="hidden" name="shift_id" value={l.shift_id} />
                              <Field label="Leave out of payroll because"><input name="reason" minLength={3} maxLength={500} required /></Field>
                              <button className="button secondary small" type="submit">Leave out</button>
                            </form>
                          </details>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </HubShell>
  );
}
