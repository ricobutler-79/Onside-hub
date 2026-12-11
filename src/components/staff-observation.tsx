// Read-only pieces of a staff observation, shared by the HR pages and the member of staff's own page.
import { BadgeCheck, MessagesSquare } from 'lucide-react';
import { formatDate } from '@/lib/labels';
import type { ObservationContext } from '@/lib/observation';
import {
  contextLabels, groupOptions, overallLabels, scoreLabels, scoreTally, staffStandards, standardTitle,
  type Overall, type StaffRatings,
} from '@/lib/staff-observation';

export type SelfAssessment = { strengths: string[]; improve: string | null; note: string | null; at: string | null };

/** What the member of staff said before the observation. `mine` words it for their own page. */
export function SelfAssessmentSummary({ context, self, mine = false }: { context: ObservationContext; self: SelfAssessment; mine?: boolean }) {
  const strengths = self.strengths.map((key) => standardTitle(context, key)).filter(Boolean);
  const improve = standardTitle(context, self.improve);
  if (!self.at) {
    return <p className="so-self is-empty">{mine ? 'You didn’t fill in a self-assessment for this one.' : 'No self-assessment yet. They can fill it in on the Onside portal until you share this.'}</p>;
  }
  return (
    <dl className="so-self">
      <div><dt>{mine ? 'My strengths' : 'Their strengths'}</dt><dd>{strengths.length ? strengths.join(', ') : '—'}</dd></div>
      <div><dt>{mine ? 'I want to get better at' : 'Wants to get better at'}</dt><dd>{improve ?? '—'}</dd></div>
      {self.note && <div><dt>{mine ? 'I asked my observer to look at' : 'Asked you to look at'}</dt><dd>{self.note}</dd></div>}
    </dl>
  );
}

/** The four score counts as small coloured dots (strong first), then how many were not seen. */
export function ScoreDots({ ratings, context }: { ratings: StaffRatings | null; context: ObservationContext }) {
  const tally = scoreTally(ratings, context);
  return (
    <span className="so-dots" aria-label={`${tally[4]} strong, ${tally[3]} secure, ${tally[2]} developing, ${tally[1]} needs support, ${tally.ns} not seen`}>
      <i className="is-4">{tally[4]}</i><i className="is-3">{tally[3]}</i><i className="is-2">{tally[2]}</i><i className="is-1">{tally[1]}</i><i className="is-ns">{tally.ns}</i>
    </span>
  );
}

export type SharedObservation = {
  context: ObservationContext;
  observed_on: string | null; setting: string | null; year_group: string | null; activity: string | null; observer: string | null;
  ratings: StaffRatings | null; overall: Overall | null; went_well: string | null; next_steps: string | null;
  self_strengths: string[]; self_improve: string | null;
  reply_well: string | null; reply_help: string | null; read_at: string | null; discussed_at: string | null;
};

/** A shared observation, read only: the session, each standard with its score, and the summary. */
export function ObservationRecord({ observation: o, mine = false }: { observation: SharedObservation; mine?: boolean }) {
  const ratings = o.ratings ?? {};
  return (
    <>
      <dl className="so-facts">
        <div><dt>Date</dt><dd>{formatDate(o.observed_on)}</dd></div>
        <div><dt>Type</dt><dd>{contextLabels[o.context]}</dd></div>
        <div><dt>School or setting</dt><dd>{o.setting ?? '—'}</dd></div>
        <div><dt>{groupOptions[o.context].label}</dt><dd>{o.year_group ?? '—'}</dd></div>
        {o.context === 'schools' && <div><dt>Activity area</dt><dd>{o.activity ?? '—'}</dd></div>}
        <div><dt>Observed by</dt><dd>{o.observer ?? '—'}</dd></div>
        <div><dt>Overall</dt><dd>{o.overall ? <strong className={`so-overall-word is-${o.overall}`}>{overallLabels[o.overall]}</strong> : 'Not given'}</dd></div>
        <div><dt>Scores</dt><dd><ScoreDots ratings={ratings} context={o.context} /></dd></div>
      </dl>
      <ol className="so-rows">
        {staffStandards[o.context].map((standard, i) => {
          const rating = ratings[standard.key];
          const score = rating?.score ?? 'ns';
          return (
            <li key={standard.key}>
              <span className="so-n">{i + 1}</span>
              <div className="so-row-text">
                <strong>
                  {standard.title}
                  {o.self_strengths.includes(standard.key) && <em className="so-tag is-strength">{mine ? 'A strength you named' : 'A strength they named'}</em>}
                  {o.self_improve === standard.key && <em className="so-tag is-improve">{mine ? 'One you wanted to get better at' : 'One they wanted to get better at'}</em>}
                </strong>
                {rating?.seen?.length ? <small>{rating.seen.join(' · ')}</small> : null}
                {rating?.note ? <p>{rating.note}</p> : null}
              </div>
              <span className={`so-mark is-${score}`}><i>{score === 'ns' ? '–' : score}</i>{scoreLabels[score]}</span>
            </li>
          );
        })}
      </ol>
      <div className="so-two">
        <div><h3>What went well</h3><p>{o.went_well ?? '—'}</p></div>
        <div><h3>Next steps we agreed</h3><p>{o.next_steps ?? '—'}</p></div>
      </div>
    </>
  );
}

/** The member of staff's reply, as HR sees it. */
export function ObservationReply({ observation: o, firstName }: { observation: SharedObservation; firstName: string }) {
  return (
    <>
      <div className="so-two">
        <div><h3>What {firstName} thought went well</h3><p>{o.reply_well ?? 'No answer yet.'}</p></div>
        <div><h3>What {firstName} would like help with</h3><p>{o.reply_help ?? 'No answer yet.'}</p></div>
      </div>
      <p className="so-ticks">
        <span className={o.read_at ? 'is-done' : ''}><BadgeCheck size={16} aria-hidden="true" /> {o.read_at ? `Read on ${formatDate(o.read_at)}` : 'Not yet marked as read'}</span>
        <span className={o.discussed_at ? 'is-done' : ''}><MessagesSquare size={16} aria-hidden="true" /> {o.discussed_at ? `Talked through on ${formatDate(o.discussed_at)}` : 'Not yet marked as talked through'}</span>
      </p>
    </>
  );
}
