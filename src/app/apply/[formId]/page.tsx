import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApplicantShell } from '@/components/applicant-shell';
import { ApplicationFields } from '@/components/application-fields';
import { ApplicationSummary } from '@/components/application-summary';
import { BackLink, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import type { ApplicationAnswers } from '@/lib/application-form';
import { formStatus, type FormStatus } from '@/lib/form-status';
import { formatDate } from '@/lib/labels';
import { saveApplication } from '../actions';

export const metadata = { title: 'Your application' };

type Form = {
  id: string;
  application_id: string;
  role_title: string;
  club_name: string;
  status: FormStatus;
  data: ApplicationAnswers;
  submitted_at: string | null;
  review_note: string | null;
};

export default async function ApplicationFormPage({ params, searchParams }: PageProps<{ formId: string }>) {
  const { formId } = await params;
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();

  const { data } = await supabase.from('application_forms').select('*').eq('id', formId).maybeSingle();
  const form = data as Form | null;
  if (!form) notFound();

  const editable = form.status === 'draft' || form.status === 'changes_requested';
  const status = formStatus(form.status);

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Your applications</BackLink>
      <PageHeading eyebrow={form.club_name} title={form.role_title} description="Application form">
        <Pill tone={status.tone}>{status.applicantLabel}</Pill>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {form.status === 'changes_requested' && form.review_note && (
        <p className="callout warn spaced"><strong>Please update your application:</strong> {form.review_note}</p>
      )}

      {editable ? (
        <form action={saveApplication}>
          <input type="hidden" name="form_id" value={form.id} />
          <ApplicationFields answers={form.data} />
          <div className="sticky-actions">
            <button className="button secondary" type="submit" name="intent" value="save">Save and finish later</button>
            <button className="button primary" type="submit" name="intent" value="submit">Send application</button>
          </div>
        </form>
      ) : (
        <>
        <section className="sent-next">
          <div>
            <h2>{form.status === 'accepted' ? 'Your application has been accepted' : 'Thanks, we’ve got your application'}</h2>
            <p>{form.status === 'accepted'
              ? 'We’ll be in touch about the next step. Check your portal for anything to send or sign.'
              : 'While we read it, check your CV is sent. Your ID and right to work are checked securely through Zinc later.'}</p>
          </div>
          <Link className="button danger" href="/apply#files">{form.status === 'accepted' ? 'Go to your portal' : 'Your documents'}</Link>
        </section>
        <Panel title="Your answers" description={form.submitted_at ? `Sent ${formatDate(form.submitted_at)}` : undefined}>
          <div className="panel-body">
            <ApplicationSummary answers={form.data} />
          </div>
        </Panel>
        </>
      )}
    </ApplicantShell>
  );
}
