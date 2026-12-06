// The Onside ID: a digital staff card. The club's team see it on a person's record;
// a partner school sees it after looking the person up by DBS number and surname.
import { Check, X } from 'lucide-react';
import { formatDate } from '@/lib/labels';

export function OnsideId({
  firstName,
  lastName,
  club,
  jobTitle,
  photoSrc,
  dbsNumber,
  dbsCheckedOn,
  status,
}: {
  firstName: string;
  lastName: string;
  club: string;
  jobTitle?: string | null;
  /** Address of the photo, or null to show initials. */
  photoSrc: string | null;
  dbsNumber: string | null;
  dbsCheckedOn: string | null;
  /** Passport result, shown to the club's own team only. */
  status?: { ok: boolean; text: string };
}) {
  return (
    <section className="onside-id" aria-label="Onside ID">
      <div className="onside-id-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <span>Onside ID</span>
      </div>
      <div className="onside-id-body">
        {photoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="onside-id-photo" src={photoSrc} alt={`Photo of ${firstName} ${lastName}`} width={96} height={120} />
        ) : (
          <span className="onside-id-photo is-empty" aria-hidden="true">{firstName.charAt(0)}{lastName.charAt(0)}</span>
        )}
        <div className="onside-id-who">
          <strong>{firstName} {lastName}</strong>
          {jobTitle && <span>{jobTitle}</span>}
          <span>{club}</span>
          {status && (
            <span className={`onside-id-status ${status.ok ? 'is-good' : 'is-bad'}`}>
              {status.ok ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
              {status.text}
            </span>
          )}
        </div>
      </div>
      <dl className="onside-id-facts">
        <div>
          <dt>DBS certificate</dt>
          <dd>{dbsNumber ?? 'Not verified'}</dd>
        </div>
        <div>
          <dt>DBS checked</dt>
          <dd>{dbsNumber ? formatDate(dbsCheckedOn) : '—'}</dd>
        </div>
      </dl>
    </section>
  );
}
