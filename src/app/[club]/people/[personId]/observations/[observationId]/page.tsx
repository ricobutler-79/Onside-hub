import { notFound } from 'next/navigation';
import { Download, Send } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { ObservationRecord, ObservationReply, SelfAssessmentSummary, type SharedObservation } from '@/components/staff-observation';
import { BackLink, Field, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import {
  SCORES, activityOptions, contextLabels, groupOptions, isContext, overallLabels, scoreLabels, staffStandards,
  type ObservationStatus, type Overall,
} from '@/lib/staff-observation';
import { removeStaffObservation, saveStaffObservation } from '../../../observation-actions';

export const metadata = { title: 'Observation' };

type Row = SharedObservation & {
  id: string; status: ObservationStatus; planned_for: string | null; self_note: string | null; self_at: string | null; shared_at: string | null;
  people: { first_name: string; last_name: string } | null;
};

/** HR: fill in an observation (built for a tablet: big tap targets, little typing), or read a shared one. */
export default async function StaffObservationPage({ params, searchParams }: PageProps<{ club: string; personId: string; observationId: string }>) {
  const { club: slug, personId, observationId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);
  const isId = (value: string) => /^[0-9a-f-]{36}$/i.test(value);
  if (!isId(personId) || !isId(observationId)) notFound();

  // Row level security: HR managers and the owner only.
  const { data } = await supabase.from('staff_observations')
    .select('*, people ( first_name, last_name )')
    .eq('org_id', club.id).eq('person_id', personId).eq('id', observationId).maybeSingle();
  const o = data as unknown as Row | null;
  if (!o || !o.people || !isContext(o.context)) notFound();

  const context = o.context;
  const { first_name: firstName, last_name: lastName } = o.people;
  const base = `/${club.slug}/people/${personId}/observations`;
  const ratings = o.ratings ?? {};
  const self = { strengths: o.self_strengths ?? [], improve: o.self_improve, note: o.self_note, at: o.self_at };
  const shared = o.status === 'shared';
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="person_id" value={personId} />
      <input type="hidden" name="observation_id" value={o.id} />
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={base}>{firstName}’s observations</BackLink>
      <PageHeading
        eyebrow={contextLabels[context]}
        title={`Observation · ${firstName} ${lastName}`}
        description={shared
          ? `Shared with ${firstName} on ${formatDate(o.shared_at)}. It can no longer be changed.`
          : `Only you and HR can see this until you share it with ${firstName}.`}
      >
        {shared && <a className="button secondary" href={`${base}/${o.id}/pdf`}><Download size={16} aria-hidden="true" /> Save as PDF</a>}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="so">
        <Panel title={`${firstName}’s self-assessment`} description="Filled in by them before the observation.">
          <SelfAssessmentSummary context={context} self={self} />
        </Panel>

        {shared ? (
          <>
            <Panel title="What was observed"><div className="so-body"><ObservationRecord observation={o} /></div></Panel>
            <Panel title={`${firstName}’s reply`} description="Their side of the conversation, added on the Onside portal.">
              <div className="so-body"><ObservationReply observation={o} firstName={firstName} /></div>
            </Panel>
          </>
        ) : (
          <form className="so" action={saveStaffObservation}>
            {hidden}
            <Panel title="Session">
              <div className="so-body">
                <div className="so-grid">
                  <Field label="Date"><input id="obs-date" type="date" name="observed_on" defaultValue={o.observed_on ?? o.planned_for ?? ''} /></Field>
                  <Field label="School or setting"><input id="obs-setting" name="setting" maxLength={120} defaultValue={o.setting ?? ''} autoComplete="off" /></Field>
                  <Field label="Observed by"><input id="obs-observer" name="observer" maxLength={120} defaultValue={o.observer ?? ''} autoComplete="off" /></Field>
                </div>
                <fieldset className="so-fieldset">
                  <legend>{groupOptions[context].label}</legend>
                  <div className="so-picks">
                    {groupOptions[context].options.map((option) => (
                      <label className="so-pick is-solid" key={option}><input type="radio" name="year_group" value={option} defaultChecked={o.year_group === option} /><span>{option}</span></label>
                    ))}
                  </div>
                </fieldset>
                {context === 'schools' && (
                  <fieldset className="so-fieldset">
                    <legend>Activity area (national curriculum)</legend>
                    <div className="so-picks">
                      {activityOptions.map((option) => (
                        <label className="so-pick is-solid" key={option}><input type="radio" name="activity" value={option} defaultChecked={o.activity === option} /><span>{option}</span></label>
                      ))}
                    </div>
                  </fieldset>
                )}
              </div>
            </Panel>

            <ul className="so-key" aria-label="How to score">
              {SCORES.map((score) => <li key={score}><i className={`is-${score}`} />{score} {scoreLabels[score]}</li>)}
              <li><i className="is-ns" />Not seen: nothing has to be scored</li>
            </ul>

            {staffStandards[context].map((standard, i) => {
              const rating = ratings[standard.key];
              return (
                <fieldset className="so-std" key={standard.key}>
                  <legend className="visually-hidden">{standard.title}</legend>
                  <div className="so-std-head">
                    <div>
                      <h3><span className="so-n">{i + 1}</span>{standard.title}</h3>
                      <p>{standard.look}</p>
                      <p className="so-tags">
                        {standard.basis && <em className="so-tag">DfE {standard.basis}</em>}
                        {self.strengths.includes(standard.key) && <em className="so-tag is-strength">Their strength</em>}
                        {self.improve === standard.key && <em className="so-tag is-improve">They want to improve this</em>}
                      </p>
                    </div>
                    <div className="so-score" role="group" aria-label={`Score for ${standard.title}`}>
                      {SCORES.map((score) => (
                        <label className={`so-dot is-${score}`} key={score} title={scoreLabels[score]}>
                          <input type="radio" name={`score.${standard.key}`} value={score} defaultChecked={rating?.score === score} />
                          <span>{score}</span>
                        </label>
                      ))}
                      <label className="so-dot is-ns">
                        <input type="radio" name={`score.${standard.key}`} value="ns" defaultChecked={rating?.score === 'ns'} />
                        <span>Not seen</span>
                      </label>
                    </div>
                  </div>
                  <div className="so-picks" role="group" aria-label={`Seen in ${standard.title}`}>
                    {standard.seen.map((item) => (
                      <label className="so-pick is-tick" key={item}>
                        <input type="checkbox" name={`seen.${standard.key}`} value={item} defaultChecked={rating?.seen?.includes(item)} />
                        <span>{item}</span>
                      </label>
                    ))}
                  </div>
                  <input className="so-note" id={`note-${standard.key}`} name={`note.${standard.key}`} maxLength={1000} defaultValue={rating?.note ?? ''}
                    placeholder="Anything to add? (optional)" aria-label={`Notes: ${standard.title}`} autoComplete="off" />
                </fieldset>
              );
            })}

            <Panel title="Summary">
              <div className="so-body">
                <fieldset className="so-fieldset">
                  <legend>Overall</legend>
                  <div className="so-overall">
                    {(Object.keys(overallLabels) as Overall[]).map((value) => (
                      <label className={`so-pick is-${value}`} key={value}><input type="radio" name="overall" value={value} defaultChecked={o.overall === value} /><span>{overallLabels[value]}</span></label>
                    ))}
                  </div>
                </fieldset>
                <div className="so-grid is-two">
                  <Field label="What went well"><textarea id="obs-well" name="went_well" rows={3} maxLength={4000} defaultValue={o.went_well ?? ''} /></Field>
                  <Field label="Next steps we agreed"><textarea id="obs-next" name="next_steps" rows={3} maxLength={4000} defaultValue={o.next_steps ?? ''} /></Field>
                </div>
              </div>
            </Panel>

            <section className="so-actions">
              <p>Save as often as you like. Sharing shows it to {firstName}, emails them and locks your side, so they can reply.</p>
              <div className="button-row">
                <button className="button secondary" type="submit" name="intent" value="save">Save</button>
                <button className="button accent" type="submit" name="intent" value="share"><Send size={16} aria-hidden="true" /> Save and share with {firstName}</button>
              </div>
            </section>
          </form>
        )}

        {!shared && (
          <form className="so-remove" action={removeStaffObservation}>
            {hidden}
            <button className="button secondary small" type="submit">Remove this planned observation</button>
          </form>
        )}
      </div>
    </HubShell>
  );
}
