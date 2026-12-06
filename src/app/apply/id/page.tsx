import { ApplicantShell } from '@/components/applicant-shell';
import { BackLink, PageHeading, Panel } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import type { PersonStatus } from '@/lib/types';
import { OnsideIdCard } from '@/components/onside-id-card';

export const metadata = { title: 'Your Onside ID' };

type Card = {
  person_id: string;
  club: string;
  first_name: string;
  last_name: string;
  job_title: string | null;
  setting: string | null;
  status: PersonStatus;
  cleared: boolean;
  dbs_checked_on: string | null;
  photo_path: string | null;
};

/**
 * OnsideID: a live staff ID to show at a school's front desk. "Cleared" uses the
 * same checks as starting work (ID, right to work and DBS verified), worked out
 * by the database each time the page opens.
 */
export default async function OnsideIdPage() {
  const { supabase, email } = await requireApplicant();
  const { data } = await supabase.rpc('my_onside_id');
  const cards = (data ?? []) as Card[];

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <PageHeading eyebrow="Onside portal" title="Your Onside ID"
        description="Show this at a school’s front desk. The school can also check it for themselves." />

      {cards.length === 0 && (
        <Panel title="No staff ID yet">
          <p className="empty">Your Onside ID appears here once you’re set up as a member of staff. Please ask HR.</p>
        </Panel>
      )}

      {cards.map((card) => (
        <OnsideIdCard
          key={card.person_id}
          card={{
            firstName: card.first_name,
            lastName: card.last_name,
            jobTitle: card.job_title,
            club: card.club,
            setting: card.setting,
            status: card.status,
            cleared: card.cleared,
            dbsCheckedOn: card.dbs_checked_on,
            photoSrc: card.photo_path ? `/apply/id/${card.person_id}/photo?v=${card.photo_path.split('/').pop()}` : null,
          }}
        />
      ))}

      {cards.length > 0 && !cards.some((c) => c.photo_path) && (
        <p className="small muted">No photo yet? Ask HR to add one to your record.</p>
      )}
    </ApplicantShell>
  );
}
