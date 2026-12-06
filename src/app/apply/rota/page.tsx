import { ApplicantShell } from '@/components/applicant-shell';
import { BackLink, PageHeading, Panel } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { timeText } from '@/lib/rota';
import type { Shift } from '@/lib/types';

export const metadata = { title: 'Your shifts' };

/** A staff member's own planned shifts. Row level security returns only theirs. */
export default async function MyShiftsPage() {
  const { supabase, email } = await requireApplicant();
  const today = new Date().toISOString().slice(0, 10);
  const [shiftsResult, sitesResult] = await Promise.all([
    supabase.from('shifts').select('id, site_id, shift_date, starts_at, ends_at, label')
      .eq('status', 'planned').gte('shift_date', today).order('shift_date').order('starts_at').limit(120),
    supabase.from('sites').select('id, name'),
  ]);
  const shifts = (shiftsResult.data ?? []) as Pick<Shift, 'id' | 'site_id' | 'shift_date' | 'starts_at' | 'ends_at' | 'label'>[];
  const siteName = new Map(((sitesResult.data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <PageHeading eyebrow="Onside portal" title="Your shifts" description="If you can’t make a shift, tell your manager as soon as you can." />
      <Panel title="Coming up">
        {shifts.length === 0 ? (
          <p className="empty">You’re not on the rota yet.</p>
        ) : (
          <table className="table">
            <tbody>
              {shifts.map((s) => (
                <tr key={s.id}>
                  <td>
                    <strong>{new Date(`${s.shift_date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</strong>
                    <small>{s.label} · {siteName.get(s.site_id) ?? ''}</small>
                  </td>
                  <td>{timeText(s.starts_at)}–{timeText(s.ends_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </ApplicantShell>
  );
}
