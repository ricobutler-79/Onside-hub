import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApplicantShell } from '@/components/applicant-shell';
import { ApplicationFields } from '@/components/application-fields';
import { ApplicationSummary } from '@/components/application-summary';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import type { ApplicationAnswers } from '@/lib/application-form';
import { formStatus, type FormStatus } from '@/lib/form-status';
import { formatDate } from '@/lib/labels';
import { saveApplication, submitDeclaration } from '../actions';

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

  const [declarationResult, canDeclareResult] = await Promise.all([
    supabase.from('safeguarding_declarations').select('has_disclosure, declared_on')
      .eq('application_id', form.application_id).maybeSingle(),
    supabase.rpc('can_declare', { p_application: form.application_id }),
  ]);
  const declaration = declarationResult.data as { has_disclosure: boolean; declared_on: string } | null;
  const canDeclare = canDeclareResult.data === true;

  const editable = form.status === 'draft' || form.status === 'changes_requested';
  const status = formStatus(form.status);

  // The safeguarding declaration is the last part of the application. Once the form has been sent and the
  // declaration is still to do, it moves to the top so it can't be missed.
  const declarationPanel = (canDeclare || declaration) ? (
        <Panel title="Safeguarding declaration" description="The last part of your application. This role involves working with children.">
          <div className="panel-body form">
            {declaration && !canDeclare ? (
              <p>Thank you — your declaration was recorded on {formatDate(declaration.declared_on)}.</p>
            ) : (
              <form className="form" action={submitDeclaration}>
                <input type="hidden" name="form_id" value={form.id} />
                <p className="small">
                  Please don’t type any details about offences, cautions or health here. If there’s anything you’d like to
                  discuss, say so below and someone from HR will contact you privately.
                </p>
                <label className="checkbox">
                  <input type="checkbox" name="commitments" required />
                  <span>
                    I will follow the club’s safeguarding policy, report any concern about a child’s welfare straight away,
                    and tell the club if anything changes that could affect my suitability to work with children.
                  </span>
                </label>
                <label className="checkbox">
                  <input type="checkbox" name="duty_to_tell" required />
                  <span>
                    I will tell the club straight away if I am arrested, charged, cautioned or convicted of any offence, or if
                    I become the subject of a safeguarding or child protection investigation, at any time while I am applying
                    to or working for the club.
                  </span>
                </label>
                <Field label="Is there anything you’d like to discuss in confidence about your suitability to work with children?">
                  <select name="has_disclosure" defaultValue={declaration ? (declaration.has_disclosure ? 'yes' : 'no') : ''} required>
                    <option value="" disabled>Choose…</option>
                    <option value="no">No</option>
                    <option value="yes">Yes, please contact me</option>
                  </select>
                </Field>
                <div className="button-row">
                  <button className="button primary" type="submit">
                    {declaration ? 'Update declaration' : 'Send declaration'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </Panel>
  ) : null;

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

      {!editable && !declaration && declarationPanel}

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
      {(editable || declaration) && declarationPanel}
    </ApplicantShell>
  );
}
