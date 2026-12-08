// Read-only view of an application form, for staff and for applicants after sending it.
// Laid out to be scanned: facts as tiles, experience as a dated timeline, referees as cards.
import { Baby, Briefcase, Check, GraduationCap, HeartHandshake, Mail, Quote } from 'lucide-react';
import { findGaps, historyKindLabels, refereeKindLabels, type ApplicationAnswers, type HistoryKind, type RefereeKind } from '@/lib/application-form';
import { formatDate } from '@/lib/labels';

const yesNo = (v?: string) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : '—');
const licence: Record<string, string> = { full: 'Full', provisional: 'Provisional', none: 'None' };
const monthLabel = (ym: string) =>
  ym ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const kindIcon = { job: Briefcase, education: GraduationCap, volunteering: HeartHandshake } as const;
const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export function ApplicationSummary({ answers }: { answers: ApplicationAnswers }) {
  const a = answers;
  const gaps = findGaps(a.history ?? []);
  const facts: [string, React.ReactNode, boolean?][] = [
    ['Phone', a.phone || '—'],
    ['Date of birth', formatDate(a.date_of_birth)],
    ['Right to work in the UK', yesNo(a.right_to_work)],
    ['Driving licence', licence[a.driving_licence ?? ''] ?? '—'],
    ['Address', [a.address_line1, a.address_line2, a.town, a.postcode].filter(Boolean).join(', ') || '—', true],
    ['Emergency contact', [a.emergency_name, a.emergency_relationship, a.emergency_phone].filter(Boolean).join(' · ') || '—', true],
  ];
  const paragraphs = (a.statement ?? '').split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);

  return (
    <div className="sum">
      <section className="sum-section">
        <h3>Personal details</h3>
        <dl className="sum-facts">
          {facts.map(([label, value, wide]) => (
            <div key={label} className={wide ? 'is-wide' : undefined}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
          <div className="is-wide">
            <dt>Days available</dt>
            <dd>
              <span className="sum-days">
                {DAY_KEYS.map((d) => <span key={d} className={a.days?.includes(d) ? 'is-on' : undefined}>{d[0]!.toUpperCase() + d.slice(1, 3)}</span>)}
              </span>
              {a.availability_notes && <small>{a.availability_notes}</small>}
            </dd>
          </div>
        </dl>
      </section>

      <section className="sum-section">
        <h3>Experience</h3>
        {a.history?.length ? (
          <ol className="sum-timeline">
            {a.history.map((h, i) => {
              const Icon = kindIcon[(h.kind as HistoryKind) ?? 'job'] ?? Briefcase;
              return (
                <li key={i}>
                  <span className="sum-when"><b>{h.current ? 'Now' : monthLabel(h.to) || '—'}</b><small>from {monthLabel(h.from) || '—'}</small></span>
                  <span className="sum-node"><Icon size={14} aria-hidden="true" /></span>
                  <div className="sum-what">
                    <strong>{h.role || 'Role not given'}</strong>
                    <span>{h.organisation}</span>
                    <span className="sum-chips">
                      {h.kind && h.kind in historyKindLabels && <span className="sum-chip">{historyKindLabels[h.kind as HistoryKind]}</span>}
                      {h.with_children && <span className="sum-chip is-good"><Baby size={12} aria-hidden="true" /> Worked with children</span>}
                    </span>
                    {h.summary && <p>{h.summary}</p>}
                    {!h.current && h.reason_leaving && <p className="sum-muted">Reason for leaving: {h.reason_leaving}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="sum-muted">None given.</p>
        )}
        {gaps.length > 0 && (
          <p className="callout warn">
            Gaps of 3 months or more: {gaps.join('; ')}.<br />
            Explanation: {a.gaps || 'none given'}
          </p>
        )}
      </section>

      <section className="sum-section">
        <h3>Qualifications</h3>
        {a.qualifications?.length ? (
          <ul className="sum-rows">
            {a.qualifications.map((q, i) => (
              <li key={i}>
                <strong>{q.title}</strong>
                {(q.level || q.provider) && <span className="sum-chip">{q.level || q.provider}</span>}
                <small>{monthLabel(q.achieved)}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sum-muted">None given.</p>
        )}
      </section>

      <section className="sum-section">
        <h3>Referees</h3>
        <ul className="sum-referees">
          {(a.referees ?? []).filter((r) => r.name).map((r, i) => (
            <li key={i}>
              <span className="sum-avatar" aria-hidden="true">{r.name.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{r.name}</strong>
                <span>{[r.relationship, r.organisation].filter(Boolean).join(' · ') || 'Relationship not given'}</span>
                <span className="sum-email"><Mail size={12} aria-hidden="true" /> {r.email}</span>
                <span className="sum-chips">
                  {r.kind && r.kind in refereeKindLabels && <span className="sum-chip">{refereeKindLabels[r.kind as RefereeKind]}</span>}
                  <span className={`sum-chip ${r.contact_before_offer === 'no' ? 'is-warn' : ''}`}>
                    {r.contact_before_offer === 'no' ? 'Contact only after an offer' : 'Can be contacted now'}
                  </span>
                </span>
              </div>
            </li>
          ))}
        </ul>
        <p className={`sum-consent ${a.referees_consent ? 'is-yes' : ''}`}>
          {a.referees_consent && <Check size={14} aria-hidden="true" />}
          {a.referees_consent ? 'Agreed that Onside can contact these referees' : 'Not yet agreed that Onside can contact these referees'}
        </p>
      </section>

      <section className="sum-section">
        <h3>Personal statement</h3>
        {paragraphs.length ? (
          <blockquote className="sum-statement">
            <Quote size={20} aria-hidden="true" />
            {paragraphs.map((p, i) => <p key={i}>{p}</p>)}
          </blockquote>
        ) : (
          <p className="sum-muted">None given.</p>
        )}
      </section>
    </div>
  );
}
