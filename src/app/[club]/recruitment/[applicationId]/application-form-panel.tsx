// "Application form" panel on the staff application page.
import { Mail } from 'lucide-react';
import { ApplicationSummary } from '@/components/application-summary';
import { Field, Panel, Pill } from '@/components/ui';
import type { ApplicationAnswers } from '@/lib/application-form';
import { formStatus, type FormStatus } from '@/lib/form-status';
import { formatDate } from '@/lib/labels';
import { inviteApplicant, resendApplicantLink, reviewApplicationForm } from '../applicant-actions';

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
}: {
  hidden: React.ReactNode;
  form: ApplicationFormRow | null;
  applicantEmail: string | null;
}) {
  if (!form) {
    return (
      <Panel title="Application form" description="The applicant fills it in online.">
        <div className="panel-body">
          {applicantEmail ? (
            <form action={inviteApplicant}>
              {hidden}
              <p className="small muted spaced">
                We’ll email {applicantEmail} a secure sign-in link. They complete their details, history with any gaps
                explained, qualifications, referees and a supporting statement.
              </p>
              <button className="button accent" type="submit">
                <Mail size={16} aria-hidden="true" /> Send application form
              </button>
            </form>
          ) : (
            <p className="muted small">Add the applicant’s email address to their record to send the form.</p>
          )}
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
          <ApplicationSummary answers={form.data} />
        )}

        {form.status === 'submitted' && (
          <form className="form spaced-top" action={reviewApplicationForm}>
            {hidden}
            <input type="hidden" name="form_id" value={form.id} />
            <Field label="Note to the applicant" hint="Needed if you send it back, e.g. “Please explain the gap in 2024.”">
              <textarea name="review_note" maxLength={2000} />
            </Field>
            <div className="button-row">
              <button className="button accent small" name="decision" value="accept" type="submit">
                Accept application
              </button>
              <button className="button secondary small" name="decision" value="changes" type="submit">
                Send back for changes
              </button>
            </div>
          </form>
        )}
      </div>
    </Panel>
  );
}
