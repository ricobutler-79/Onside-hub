import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { RotaCards, buildRotaDays, dayLabels } from '@/components/rota-cards';
import { RotaDeck } from '@/components/rota-deck';
import { BackLink } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { durationText } from '@/lib/rota';
import { londonNow, rotaStartDay } from '@/lib/rota-day';

export const metadata = { title: 'Rota' };

type Span = { starts_on: string; ends_on: string; label?: string };

/**
 * A member of staff's next two weeks as the same day cards they see in the Onside portal.
 * For anyone who can open the rota. View only: changes are made on the rota.
 */
export default async function PersonRotaPage({ params }: { params: Promise<{ club: string; personId: string }> }) {
  const { club: slug, personId } = await params;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);
  if (!/^[0-9a-f-]{36}$/i.test(personId)) notFound();

  // Same as the staff member sees: from 6pm it starts on the next day; weekends start on Monday.
  const realToday = londonNow().date;
  const today = rotaStartDay();
  const to = new Date(Date.parse(`${today}T12:00:00Z`) + 13 * 86_400_000).toISOString().slice(0, 10);

  const [personResult, shiftsResult, sitesResult, leaveResult, bankResult, closureResult, schoolResult] = await Promise.all([
    supabase.from('people').select('id, first_name, last_name').eq('org_id', club.id).eq('id', personId).maybeSingle(),
    // Published shifts only, as the member of staff sees them.
    supabase.from('shifts').select('id, site_id, shift_date, starts_at, ends_at, label, break_minutes')
      .eq('org_id', club.id).eq('person_id', personId).eq('status', 'planned').eq('is_draft', false)
      .gte('shift_date', today).lte('shift_date', to).order('shift_date').order('starts_at'),
    supabase.from('sites').select('id, name').eq('org_id', club.id),
    // Leave shows for HR managers and the owner (row level security); others see the shifts only.
    supabase.from('leave_requests').select('starts_on, ends_on').eq('org_id', club.id).eq('person_id', personId)
      .eq('status', 'approved').lte('starts_on', to).gte('ends_on', today),
    supabase.from('bank_holidays').select('day, label').eq('org_id', club.id).gte('day', today).lte('day', to),
    supabase.from('leave_closures').select('starts_on, ends_on, label').eq('org_id', club.id).lte('starts_on', to).gte('ends_on', today),
    supabase.from('school_holidays').select('starts_on, ends_on, label').eq('org_id', club.id).lte('starts_on', to).gte('ends_on', today),
  ]);
  const person = personResult.data as { id: string; first_name: string; last_name: string } | null;
  if (!person) notFound();

  type Row = { id: string; site_id: string; shift_date: string; starts_at: string; ends_at: string; label: string; break_minutes: number };
  const days = buildRotaDays({
    from: today, count: 14, today: realToday,
    shifts: (shiftsResult.data ?? []) as Row[],
    leave: (leaveResult.data ?? []) as Span[],
    closures: (closureResult.data ?? []) as Span[],
    school: (schoolResult.data ?? []) as Span[],
    bank: new Map(((bankResult.data ?? []) as { day: string; label: string }[]).map((b) => [b.day, b.label])),
  });
  const siteName = new Map(((sitesResult.data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
  const shiftCount = days.reduce((n, d) => n + d.own.length, 0);
  const minutes = days.reduce((n, d) => n + d.minutes, 0);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={`/${club.slug}/people/${person.id}`}>{person.first_name} {person.last_name}</BackLink>
      <div className="rc-stage rc-in-hub">
        <header className="rc-top">
          <div>
            <span className="rc-eyebrow">What {person.first_name} sees</span>
            <h1>{person.first_name}’s rota</h1>
          </div>
        </header>
        <p className="rc-hint">
          Their next two weeks, as the cards in their Onside portal · {shiftCount} shift{shiftCount === 1 ? '' : 's'}{minutes ? ` · ${durationText(minutes)}` : ''}
        </p>
        <RotaDeck labels={dayLabels(days)} label={`${person.first_name}’s rota, day by day`}>
          <RotaCards days={days} siteName={siteName} />
        </RotaDeck>
        <p className="rc-note">To change a shift, use the rota. Drafts don’t show here until they’re published.</p>
      </div>
    </HubShell>
  );
}
