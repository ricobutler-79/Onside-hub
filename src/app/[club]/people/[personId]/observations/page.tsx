import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { ScoreDots } from '@/components/staff-observation';
import { SubmitButton } from '@/components/submit-button';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import {
  averageScore, contextLabels, isContext, overallLabels,
  type ObservationStatus, type Overall, type StaffRatings,
} from '@/lib/staff-observation';
import { planObservation } from '../../observation-actions';

export const metadata = { title: 'Observations' };

type Row = {
  id: string; context: string; status: ObservationStatus; planned_for: string | null; observed_on: string | null;
  overall: Overall | null; ratings: StaffRatings | null; self_at: string | null; read_at: string | null; replied_at: string | null;
};

/** HR: a member of staff's observations over time, and planning the next one. */
export default async function PersonObservationsPage({ params, searchParams }: PageProps<{ club: string; personId: string }>) {
  const { club: slug, personId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);
  if (!/^[0-9a-f-]{36}$/i.test(personId)) notFound();

  const [{ data: personRow }, { data: rows }] = await Promise.all([
    supabase.from('people').select('id, first_name, last_name, status').eq('org_id', club.id).eq('id', personId).maybeSingle(),
    // Row level security: HR managers and the owner only.
    supabase.from('staff_observations')
      .select('id, context, status, planned_for, observed_on, overall, ratings, self_at, read_at, replied_at')
      .eq('org_id', club.id).eq('person_id', personId).order('created_at', { ascending: false }),
  ]);
  const person = personRow as { id: string; first_name: string; last_name: string; status: string } | null;
  if (!person) notFound();
  const observations = (rows ?? []) as Row[];
  const base = `/${club.slug}/people/${person.id}`;
  const isStaff = person.status === 'active';

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={base}>{person.first_name} {person.last_name}</BackLink>
      <PageHeading
        eyebrow="Observations"
        title={`${person.first_name} ${person.last_name}`}
        description="Watch a session, score it together and agree next steps. Each one is shared with them and builds into their record over time."
      />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="so">
        <Panel title="Their observations" description={observations.length ? `${observations.length} so far, newest first` : undefined}>
          {observations.length === 0 ? (
            <p className="empty">None yet. Plan the first one below and {person.first_name} will be asked for a short self-assessment before you visit.</p>
          ) : (
            <ul className="so-list">
              {observations.map((o) => {
                const context = isContext(o.context) ? o.context : 'schools';
                const average = averageScore(o.ratings, context);
                const shared = o.status === 'shared';
                return (
                  <li key={o.id}>
                    <Link href={`${base}/observations/${o.id}`}>
                      <span className="so-list-main">
                        <strong>{shared ? formatDate(o.observed_on) : o.planned_for ? `Planned for ${formatDate(o.planned_for)}` : 'Planned'}</strong>
                        <small>{contextLabels[context]}{shared && o.overall ? ` · ${overallLabels[o.overall]}` : ''}</small>
                      </span>
                      {shared ? (
                        <>
                          <ScoreDots ratings={o.ratings} context={context} />
                          {average !== null && <span className="so-average" title="Average of the standards that were scored">{average.toFixed(1)}</span>}
                          <Pill tone={o.replied_at ? 'good' : 'info'}>{o.replied_at ? 'Replied' : o.read_at ? 'Read' : 'Shared'}</Pill>
                        </>
                      ) : (
                        <Pill tone={o.self_at ? 'good' : 'warn'}>{o.self_at ? 'Self-assessment in' : 'Waiting for self-assessment'}</Pill>
                      )}
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        {isStaff ? (
          <Panel title="Plan an observation" description={`${person.first_name} is emailed and asked for a self-assessment first. You can still go ahead without it.`}>
            <form className="form so-form" action={planObservation}>
              <input type="hidden" name="club" value={club.slug} />
              <input type="hidden" name="person_id" value={person.id} />
              <fieldset className="so-fieldset">
                <legend>Type of session</legend>
                <div className="so-picks">
                  <label className="so-pick is-solid"><input type="radio" name="context" value="schools" required defaultChecked /><span>{contextLabels.schools}</span></label>
                  <label className="so-pick is-solid"><input type="radio" name="context" value="wraparound" required /><span>{contextLabels.wraparound}</span></label>
                </div>
              </fieldset>
              <div className="so-plan-row">
                <Field label="When (optional)"><input id="plan-date" type="date" name="planned_for" /></Field>
                <SubmitButton className="button accent" pendingText="Planning…"><ClipboardCheck size={17} aria-hidden="true" /> Plan observation</SubmitButton>
              </div>
            </form>
          </Panel>
        ) : (
          <p className="so-self is-empty">Observations are for current staff. A candidate’s practical observation is on their application and stays private to HR.</p>
        )}
      </div>
    </HubShell>
  );
}
