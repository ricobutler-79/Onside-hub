import { notFound } from 'next/navigation';
import { ApplicantShell } from '@/components/applicant-shell';
import { PrintButton } from '@/components/print-button';
import { SignatureRecord } from '@/components/signature-record';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { signatureStatus } from '@/lib/labels';
import type { SignatureRequest } from '@/lib/types';
import { declineDocument, signDocument } from '../../actions';

export const metadata = { title: 'Sign a document' };

export default async function SignPage({ params, searchParams }: PageProps<{ requestId: string }>) {
  const { requestId } = await params;
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();

  const { data } = await supabase.from('signature_requests').select('*').eq('id', requestId).maybeSingle();
  const request = data as SignatureRequest | null;
  if (!request) notFound();
  const status = signatureStatus(request.status);
  const waiting = request.status === 'awaiting_employee';
  const fileHref = `/apply/sign/${request.id}/file`;

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Your applications and documents</BackLink>
      <PageHeading eyebrow={request.legal_entity} title={request.title}>
        <Pill tone={status.tone}>{waiting ? 'Ready to sign' : status.label}</Pill>
        {!waiting && <PrintButton label="Print or save a copy" />}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel title={waiting ? 'Please read carefully' : 'Your copy'}>
        <div className="panel-body">
          <SignatureRecord request={request} fileHref={fileHref} />
        </div>
      </Panel>

      {waiting && (
        <>
          <Panel title="Sign" description="Your typed name is your electronic signature.">
            <form className="form panel-body" action={signDocument}>
              <input type="hidden" name="request_id" value={request.id} />
              {!request.body && (
                <p className="small">
                  <a href={fileHref} target="_blank" rel="noopener noreferrer">Open the PDF</a> and read it before signing.
                </p>
              )}
              <label className="checkbox">
                <input type="checkbox" name="intent" required />
                <span>{request.employee_intent}</span>
              </label>
              <Field label="Your full name" hint="Exactly as the club has it, e.g. on your application">
                <input name="full_name" autoComplete="name" minLength={2} maxLength={160} required />
              </Field>
              <div className="button-row">
                <button className="button primary" type="submit">Sign</button>
              </div>
            </form>
          </Panel>
          <details className="inline-edit no-print">
            <summary>Something’s wrong in this document?</summary>
            <form className="form" action={declineDocument}>
              <input type="hidden" name="request_id" value={request.id} />
              <Field label="What needs changing?">
                <textarea name="reason" minLength={5} maxLength={500} required />
              </Field>
              <button className="button secondary small" type="submit">Don’t sign – tell the club</button>
            </form>
          </details>
        </>
      )}
    </ApplicantShell>
  );
}
