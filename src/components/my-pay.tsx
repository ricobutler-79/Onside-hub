import { Wallet } from 'lucide-react';
import { formatMonth, formatPounds } from '@/lib/labels';
import { durationText, periodRange } from '@/lib/rota';

/** One row from the my_pay() database function: the signed-in person's own pay for a period. */
export type MyPay = {
  period: string; basis: 'hourly' | 'salary' | null; hourly_pence: number | null;
  earned_pence: number; earned_minutes: number; earned_shifts: number;
  pending_pence: number; pending_minutes: number; pending_shifts: number;
  upcoming_pence: number; upcoming_minutes: number; upcoming_shifts: number;
  projected_pence: number; projected_minutes: number;
};

const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * A member of staff's pay for the current pay period: earned so far, still to come and the
 * total if every rostered shift is worked. The figures are worked out by the database.
 */
export function MyPayCard({ pay }: { pay: MyPay }) {
  const { start, end } = periodRange(pay.period);
  const hourly = pay.basis === 'hourly';
  const earned = Number(pay.earned_pence) + Number(pay.pending_pence);
  const projected = Number(pay.projected_pence);
  const share = hourly && projected > 0 ? Math.round((earned / projected) * 100) : 0;
  const shifts = (n: number) => `${n} shift${n === 1 ? '' : 's'}`;
  return (
    <section className="my-pay" aria-label="Your pay this period">
      <header>
        <span className="my-pay-icon"><Wallet size={18} aria-hidden="true" /></span>
        <div>
          <h2>Your pay · {formatMonth(pay.period)}</h2>
          <p>{day(start)} to {day(end)}{hourly && pay.hourly_pence ? ` · ${formatPounds(pay.hourly_pence)} an hour` : pay.basis === 'salary' ? ' · salaried' : ''}</p>
        </div>
      </header>
      {hourly ? (
        <>
          <div className="my-pay-figures">
            <div>
              <span>Earned so far</span>
              <strong>{formatPounds(earned)}</strong>
              <small>{durationText(pay.earned_minutes + pay.pending_minutes)} · {shifts(pay.earned_shifts + pay.pending_shifts)}</small>
            </div>
            <div>
              <span>Still to come</span>
              <strong>{formatPounds(Number(pay.upcoming_pence))}</strong>
              <small>{durationText(pay.upcoming_minutes)} · {shifts(pay.upcoming_shifts)} on your rota</small>
            </div>
            <div className="is-total">
              <span>If you work them all</span>
              <strong>{formatPounds(projected)}</strong>
              <small>{durationText(pay.projected_minutes)} this period</small>
            </div>
          </div>
          <meter className="my-pay-bar" min={0} max={100} value={share} aria-label={`${share}% of this period’s pay earned so far`} />
          <p className="my-pay-note">
            {pay.pending_shifts > 0 ? `${formatPounds(Number(pay.pending_pence))} of what you’ve earned is from ${shifts(pay.pending_shifts)} still to be confirmed. ` : ''}
            Before tax and deductions. Holiday pay is on top. The total changes if your shifts change.
          </p>
        </>
      ) : (
        <p className="my-pay-note">
          {durationText(pay.projected_minutes)} on your rota this period. {pay.basis === 'salary' ? 'You’re salaried, so you’re paid as usual.' : 'Your pay rate hasn’t been set yet.'}
        </p>
      )}
    </section>
  );
}
