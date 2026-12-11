import { notFound } from 'next/navigation';
import { BadgeCheck, Download, Send } from 'lucide-react';
import { ApplicantShell } from '@/components/applicant-shell';
import { ObservationRecord, SelfAssessmentSummary } from '@/components/staff-observation';
import { SubmitButton } from '@/components/submit-button';
import { BackLink, Field, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import { MAX_STRENGTHS, contextLabels, isContext, staffStandards } from '@/lib/staff-observation';
import { saveMyObservationReply, saveMySelfAssessment } from '../../actions';
import type { MyObservation } from '../page';

export const metadata = { title: 'Your observation' };

/**
 * Staff: one of their own observations. Before it is shared this is their self-assessment; once
 * shared it is the observation itself and their reply. Phone-first: 16px fields, no sticky bar.
 */
export default async function MyObservationPage({ params, searchParams }: PageProps<{ observationId: string }>) {
  const { observationId } = await params;
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  // The database returns only the signed-in person's own observations.
  const { data } = await supabase.rpc('my_observations');
  const o = ((data ?? []) as MyObservation[]).find((row) => row.id === observationId);
  if (!o || !isContext(o.context)) notFound();

  const context = o.context;
  const strengths = o.self_strengths ?? [];
  const self = { strengths, improve: o.self_improve, note: o.self_note, at: o.self_at };
  const shared = o.status === 'shared';

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply/observations">Your observations</BackLink>
      <PageHeading
        eyebrow={contextLabels[context]}
        title={shared ? `Your observation · ${formatDate(o.observed_on)}` : 'Before your observation'}
        description={shared
          ? 'What your observer saw, and space for your side. Only you and the people who manage HR can see this.'
          : `${o.planned_for ? `Planned for ${formatDate(o.planned_for)}. ` : ''}Two minutes on your phone. Your observer reads this before they visit.`}
      >
        {shared && <a className="button secondary" href={`/apply/observations/${o.id}/pdf`}><Download size={16} aria-hidden="true" /> Save as PDF</a>}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {!shared && (
        <form className="so" action={saveMySelfAssessment}>
          <input type="hidden" name="observation_id" value={o.id} />
          <input type="hidden" name="context" value={context} />
          <Panel title={`Hi ${o.first_name}, what are your strengths?`} description={`Tap up to ${MAX_STRENGTHS}. There are no wrong answers: this is your view.`}>
            <div className="so-body">
              <div className="so-picks" role="group" aria-label="My strengths">
                {staffStandards[context].map((standard) => (
                  <label className="so-pick is-tick" key={standard.key}>
                    <input type="checkbox" name="strengths" value={standard.key} defaultChecked={strengths.includes(standard.key)} />
                    <span>{standard.title}</span>
                  </label>
                ))}
              </div>
            </div>
          </Panel>
          <Panel title="The one you most want to get better at" description="Your observer will pay extra attention here so they can help.">
            <div className="so-body">
              <div className="so-picks" role="group" aria-label="The one I most want to get better at">
                {staffStandards[context].map((standard) => (
                  <label className="so-pick is-solid" key={standard.key}>
                    <input type="radio" name="improve" value={standard.key} defaultChecked={o.self_improve === standard.key} />
                    <span>{standard.title}</span>
                  </label>
                ))}
              </div>
              <Field label="Anything you’d like your observer to look out for? (optional)">
                <textarea id="self-note" name="note" rows={3} maxLength={1000} defaultValue={o.self_note ?? ''} enterKeyHint="done" />
              </Field>
            </div>
          </Panel>
          <section className="so-actions">
            <p>{o.self_at ? `Sent on ${formatDate(o.self_at)}. You can change it until your observation is shared with you.` : 'You can come back and change this until your observation is shared with you.'}</p>
            <SubmitButton className="button danger" pendingText="Sending…"><Send size={17} aria-hidden="true" /> {o.self_at ? 'Update my self-assessment' : 'Send to my observer'}</SubmitButton>
          </section>
        </form>
      )}

      {shared && (
        <div className="so">
          <Panel title="What you said beforehand">
            <SelfAssessmentSummary context={context} self={self} mine />
          </Panel>
          <Panel title="What your observer saw" description={o.observer ? `Observed by ${o.observer}` : undefined}>
            <div className="so-body">
              <ObservationRecord observation={{ ...o, context, self_strengths: strengths }} mine />
            </div>
          </Panel>
          <form action={saveMyObservationReply}>
            <input type="hidden" name="observation_id" value={o.id} />
            <Panel title="Your reply" description="Your side of the conversation. You can come back and add to it.">
              <div className="so-body">
                <div className="so-grid is-two">
                  <Field label="What I thought went well"><textarea id="reply-well" name="well" rows={3} maxLength={2000} defaultValue={o.reply_well ?? ''} /></Field>
                  <Field label="What I’d like help with"><textarea id="reply-help" name="help" rows={3} maxLength={2000} defaultValue={o.reply_help ?? ''} /></Field>
                </div>
                <div className="so-picks">
                  <label className="so-pick is-tick"><input type="checkbox" name="read" defaultChecked={Boolean(o.read_at)} /><span>I’ve read this{o.read_at ? ` · ${formatDate(o.read_at)}` : ''}</span></label>
                  <label className="so-pick is-tick"><input type="checkbox" name="discussed" defaultChecked={Boolean(o.discussed_at)} /><span>We talked it through{o.discussed_at ? ` · ${formatDate(o.discussed_at)}` : ''}</span></label>
                </div>
                <div className="button-row">
                  <SubmitButton className="button danger" pendingText="Saving…"><BadgeCheck size={17} aria-hidden="true" /> Save my reply</SubmitButton>
                </div>
              </div>
            </Panel>
          </form>
        </div>
      )}
    </ApplicantShell>
  );
}
