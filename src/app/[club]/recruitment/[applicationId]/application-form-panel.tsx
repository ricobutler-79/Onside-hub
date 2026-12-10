// "Application form" panel on the staff application page.
import { Check, Mail, Undo2 } from 'lucide-react';
import { ApplicationSummary } from '@/components/application-summary';
import { Field, Panel, Pill } from '@/components/ui';
import type { ApplicationAnswers } from '@/lib/application-form';
import { formStatus, type FormStatus } from '@/lib/form-status';
import { formatDate } from '@/lib/labels';
import { inviteApplicant, resendApplicantLink, reviewApplicationForm, setFormDoneElsewhere } from '../applicant-actions';

export type ApplicationFormRow = {
  id: string;
  status: FormStatus;
  data: ApplicationAnswers;
  submitted_at: string | null;
  review_note: string | null;
  updated_at: string;
};

export function ApplicationFormPanel({
  hidden,
  form,
  applicantEmail,
  doneElsewhere = false,
}: {
  hidden: React.ReactNode;
  form: ApplicationFormRow | null;
  applicantEmail: string | null;
  /** Their form was completed outside the hub (the old hub), so nothing is sent from here. */
  doneElsewhere?: boolean;
}) {
  if (!form && doneElsewhere) {
    return (
      <Panel title="Application form" description="Completed before they moved to this hub.">
        <div className="panel-body">
          <p className="flash notice">
            <Check size={18} aria-hidden="true" /> Their application form was completed on the old hub, so there is nothing to send.
          </p>
          <form action={setFormDoneElsewhere} className="form-elsewhere">
            {hidden}
            <input type="hidden" name="done" value="no" />
            <button className="button secondary small" type="submit">Undo: they still need to fill it in</button>
          </form>
          {applicantEmail && (
            <details className="inline-edit">
              <summary>Send a new application form anyway</summary>
              <form action={inviteApplicant}>
                {hidden}
                <p className="small muted spaced">This emails {applicantEmail} a sign-in link and a blank form to fill in again.</p>
                <button className="button secondary small" type="submit">
                  <Mail size={14} aria-hidden="true" /> Send application form
                </button>
              </form>
            </details>
          )}
        </div>
      </Panel>
    );
  }
  if (!form) {
    return (
      <Panel title="Application form" description="The applicant fills it in online.">
        <div className="panel-body">
          {applicantEmail ? (
            <form action={inviteApplicant}>
              {hidden}
              <p className="small muted spaced">
                We’ll email {applicantEmail} a secure sign-in link. They complete their details, history with any gaps
                explained, qualifications, referees and a personal statement.
              </p>
              <button className="button accent" type="submit">
                <Mail size={16} aria-hidden="true" /> Send application form
              </button>
            </form>
          ) : (
            <p className="muted small">Add the applicant’s email address to their record to send the form.</p>
          )}
          <form action={setFormDoneElsewhere} className="form-elsewhere">
            {hidden}
            <input type="hidden" name="done" value="yes" />
            <button className="button secondary small" type="submit">
              <Check size={14} aria-hidden="true" /> Already done (old hub or paper)
            </button>
          </form>
        </div>
      </Panel>
    );
  }

  const status = formStatus(form.status);
  return (
    <Panel
      title="Application form"
      description={form.submitted_at ? `Submitted ${formatDate(form.submitted_at)}` : `Last saved ${formatDate(form.updated_at)}`}
      actions={<Pill tone={status.tone}>{status.staffLabel}</Pill>}
    >
      <div className="panel-body">
        {form.status === 'submitted' && (
          <form className="rv-decide" action={reviewApplicationForm}>
            {hidden}
            <input type="hidden" name="form_id" value={form.id} />
            <p><strong>Read it, then decide.</strong> Accepting doesn’t verify any check.</p>
            <div className="rv-decide-actions">
              <button className="button accent small" name="decision" value="accept" type="submit">
                <Check size={14} aria-hidden="true" /> Accept application
              </button>
              <details className="rv-back">
                <summary className="button secondary small"><Undo2 size={14} aria-hidden="true" /> Send back</summary>
                <div className="rv-back-body">
                  <Field label="What should they change?" hint="They see this note, e.g. “Please explain the gap in 2024.”">
                    <textarea name="review_note" maxLength={2000} rows={2} />
                  </Field>
                  <button className="button danger small" name="decision" value="changes" type="submit">Send back for changes</button>
                </div>
              </details>
            </div>
          </form>
        )}

        {form.status === 'draft' || form.status === 'changes_requested' ? (
          <>
            {form.review_note && <p className="callout warn spaced">Your note: {form.review_note}</p>}
            <form action={resendApplicantLink}>
              {hidden}
              <button className="button secondary small" type="submit">
                <Mail size={14} aria-hidden="true" /> Resend sign-in link
              </button>
            </form>
          </>
        ) : (
          <ApplicationSummary answers={form.data} review />
        )}
      </div>
    </Panel>
  );
}
