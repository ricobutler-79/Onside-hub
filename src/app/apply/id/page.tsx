import { CircleAlert, ShieldCheck, UserRound } from 'lucide-react';
import { ApplicantShell } from '@/components/applicant-shell';
import { BackLink, PageHeading, Panel } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { formatMonth } from '@/lib/labels';
import type { PersonStatus } from '@/lib/types';
import { LiveClock } from './live-clock';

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

      {cards.map((card) => {
        const current = card.status === 'active';
        const cleared = current && card.cleared;
        return (
          <article key={card.person_id} className={`id-card ${cleared ? 'is-cleared' : 'is-not-cleared'}`}>
            <header className="id-card-head">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
              <span>Staff ID</span>
            </header>
            <div className="id-card-body">
              {card.photo_path ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="id-photo" src={`/apply/id/${card.person_id}/photo?v=${card.photo_path.split('/').pop()}`}
                  alt={`Photo of ${card.first_name} ${card.last_name}`} width={150} height={188} />
              ) : (
                <span className="id-photo is-empty" aria-label="No photo yet"><UserRound size={52} aria-hidden="true" /></span>
              )}
              <div className="id-card-who">
                <h2>{card.first_name} {card.last_name}</h2>
                {card.job_title && <p>{card.job_title}</p>}
                <p className="muted">{[card.club, card.setting].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            <div className="id-status" role="status">
              {cleared ? <ShieldCheck size={26} aria-hidden="true" /> : <CircleAlert size={26} aria-hidden="true" />}
              <div>
                <strong>
                  {cleared ? 'Cleared to work with children' : current ? 'Not cleared to work yet' : 'Not currently working for Onside'}
                </strong>
                <span>
                  {cleared
                    ? `Enhanced DBS checked ${card.dbs_checked_on ? formatMonth(card.dbs_checked_on) : ''}. ID and right to work checked.`
                    : 'Please contact the Onside office before starting.'}
                </span>
              </div>
            </div>
            <LiveClock />
          </article>
        );
      })}

      {cards.length > 0 && !cards.some((c) => c.photo_path) && (
        <p className="small muted">No photo yet? Ask HR to add one to your record.</p>
      )}
    </ApplicantShell>
  );
}
