import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { ApplicantShell } from '@/components/applicant-shell';
import { ScoreDots } from '@/components/staff-observation';
import { BackLink, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import { contextLabels, isContext, overallLabels, type ObservationStatus, type Overall, type StaffRatings } from '@/lib/staff-observation';

export const metadata = { title: 'Your observations' };

export type MyObservation = {
  id: string; club: string; first_name: string; last_name: string; context: string; status: ObservationStatus; planned_for: string | null;
  self_strengths: string[] | null; self_improve: string | null; self_note: string | null; self_at: string | null;
  observed_on: string | null; setting: string | null; year_group: string | null; activity: string | null; observer: string | null;
  ratings: StaffRatings | null; overall: Overall | null; went_well: string | null; next_steps: string | null; shared_at: string | null;
  reply_well: string | null; reply_help: string | null; read_at: string | null; discussed_at: string | null;
};

/** Staff: their own observations. The database returns only the signed-in person's, and nothing of the observer's side until it is shared. */
export default async function MyObservationsPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  const { data } = await supabase.rpc('my_observations');
  const observations = (data ?? []) as MyObservation[];

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <PageHeading eyebrow="Onside portal" title="Your observations" description="A two-way look at how your sessions are going: your view, your observer’s view and the next steps you agree." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel title={observations.length ? 'Your observations' : 'Nothing here yet'}>
        {observations.length === 0 ? (
          <p className="empty">When an observation is planned for you it will appear here, with a short self-assessment to fill in first.</p>
        ) : (
          <ul className="so-list">
            {observations.map((o) => {
              const context = isContext(o.context) ? o.context : 'schools';
              const shared = o.status === 'shared';
              return (
                <li key={o.id}>
                  <Link href={`/apply/observations/${o.id}`}>
                    <span className="so-list-main">
                      <strong>{shared ? formatDate(o.observed_on) : o.planned_for ? `Coming up on ${formatDate(o.planned_for)}` : 'Coming up'}</strong>
                      <small>{contextLabels[context]}{shared && o.overall ? ` · ${overallLabels[o.overall]}` : ''}</small>
                    </span>
                    {shared ? (
                      <>
                        <ScoreDots ratings={o.ratings} context={context} />
                        <Pill tone={o.read_at ? 'good' : 'warn'}>{o.read_at ? 'Read' : 'Ready to read'}</Pill>
                      </>
                    ) : (
                      <Pill tone={o.self_at ? 'good' : 'warn'}>{o.self_at ? 'Self-assessment sent' : 'Self-assessment to do'}</Pill>
                    )}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </ApplicantShell>
  );
}
