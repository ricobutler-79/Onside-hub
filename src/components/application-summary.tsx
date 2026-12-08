// Read-only view of an application form, for staff and for applicants after submitting.
import { findGaps, historyKindLabels, refereeKindLabels, type ApplicationAnswers, type HistoryKind, type RefereeKind } from '@/lib/application-form';
import { formatDate } from '@/lib/labels';

const yesNo = (v?: string) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : '—');
const licence: Record<string, string> = { full: 'Full', provisional: 'Provisional', none: 'None' };
const monthLabel = (ym: string) =>
  ym ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

export function ApplicationSummary({ answers }: { answers: ApplicationAnswers }) {
  const a = answers;
  const gaps = findGaps(a.history ?? []);
  return (
    <div className="summary">
      <section>
        <h3>About you</h3>
        <dl className="facts">
          <dt>Phone</dt><dd>{a.phone || '—'}</dd>
          <dt>Address</dt>
          <dd>{[a.address_line1, a.address_line2, a.town, a.postcode].filter(Boolean).join(', ') || '—'}</dd>
          <dt>Date of birth</dt><dd>{formatDate(a.date_of_birth)}</dd>
          <dt>Emergency contact</dt>
          <dd>{[a.emergency_name, a.emergency_relationship, a.emergency_phone].filter(Boolean).join(' · ') || '—'}</dd>
          <dt>Right to work in the UK</dt><dd>{yesNo(a.right_to_work)}</dd>
          <dt>Driving licence</dt><dd>{licence[a.driving_licence ?? ''] ?? '—'}</dd>
          <dt>Available</dt>
          <dd>
            {a.days?.length ? a.days.map((d) => d[0]!.toUpperCase() + d.slice(1, 3)).join(', ') : '—'}
            {a.availability_notes && <small> {a.availability_notes}</small>}
          </dd>
        </dl>
      </section>

      <section>
        <h3>Experience</h3>
        {a.history?.length ? (
          <ul className="entries">
            {a.history.map((h, i) => (
              <li key={i}>
                <strong>{h.role}</strong>, {h.organisation}{h.kind && h.kind in historyKindLabels ? <span className="entry-kind">{historyKindLabels[h.kind as HistoryKind]}</span> : null}
                <small>
                  {monthLabel(h.from)} – {h.current ? 'now' : monthLabel(h.to)}
                  {h.with_children && ' · worked with children'}
                  {h.reason_leaving && ` · left: ${h.reason_leaving}`}
                </small>
                {h.summary && <small className="entry-summary">{h.summary}</small>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None given.</p>
        )}
        {gaps.length > 0 && (
          <p className="callout warn">
            Gaps of 3 months or more: {gaps.join('; ')}.<br />
            Explanation: {a.gaps || 'none given'}
          </p>
        )}
      </section>

      <section>
        <h3>Qualifications</h3>
        {a.qualifications?.length ? (
          <ul className="entries">
            {a.qualifications.map((q, i) => (
              <li key={i}>
                <strong>{q.title}</strong>
                <small>{[q.level, q.provider, monthLabel(q.achieved)].filter(Boolean).join(' · ')}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None given.</p>
        )}
      </section>

      <section>
        <h3>Referees</h3>
        <ul className="entries">
          {(a.referees ?? []).filter((r) => r.name).map((r, i) => (
            <li key={i}>
              <strong>{r.name}</strong>, {r.relationship || 'relationship not given'}{r.kind && r.kind in refereeKindLabels ? <span className="entry-kind">{refereeKindLabels[r.kind as RefereeKind]}</span> : null}
              <small>
                {[r.organisation, r.email].filter(Boolean).join(' · ')}
                {r.contact_before_offer === 'no' && ' · contact only after an offer'}
              </small>
            </li>
          ))}
        </ul>
        <p className="small muted">
          {a.referees_consent ? 'Agreed to us contacting their referees.' : 'Has not yet agreed to us contacting their referees.'}
        </p>
      </section>

      <section>
        <h3>Personal statement</h3>
        <p className="statement">{a.statement || '—'}</p>
      </section>
    </div>
  );
}
