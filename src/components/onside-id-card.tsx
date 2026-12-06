// The OnsideID staff card. One component for the member of staff's own card in the
// portal and HR's copy on the person's record, so both always look the same.
import { CircleAlert, ShieldCheck, UserRound } from 'lucide-react';
import { formatMonth } from '@/lib/labels';
import type { PersonStatus } from '@/lib/types';
import { LiveClock } from './live-clock';

export type OnsideIdCardData = {
  firstName: string;
  lastName: string;
  jobTitle: string | null;
  club: string;
  setting: string | null;
  status: PersonStatus;
  /** From app.is_cleared() (portal) or the same rule on the person's checks (HR). */
  cleared: boolean;
  dbsCheckedOn: string | null;
  photoSrc: string | null;
};

export function OnsideIdCard({ card, hrCopy = false }: { card: OnsideIdCardData; hrCopy?: boolean }) {
  const current = card.status === 'active';
  const cleared = current && card.cleared;
  return (
    <article className={`id-card ${cleared ? 'is-cleared' : 'is-not-cleared'}${hrCopy ? ' is-hr-copy' : ''}`}>
      <header className="id-card-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <span>Staff ID</span>
      </header>
      {hrCopy && <p className="id-hr-band">HR copy · not valid as ID</p>}
      <div className="id-card-body">
        {card.photoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="id-photo" src={card.photoSrc} alt={`Photo of ${card.firstName} ${card.lastName}`} width={150} height={188} />
        ) : (
          <span className="id-photo is-empty" aria-label="No photo yet"><UserRound size={52} aria-hidden="true" /></span>
        )}
        <div className="id-card-who">
          <h2>{card.firstName} {card.lastName}</h2>
          {card.jobTitle && <p>{card.jobTitle}</p>}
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
              ? `Enhanced DBS checked ${card.dbsCheckedOn ? formatMonth(card.dbsCheckedOn) : ''}. ID and right to work checked.`
              : 'Please contact the Onside office before starting.'}
          </span>
        </div>
      </div>
      <LiveClock />
    </article>
  );
}
