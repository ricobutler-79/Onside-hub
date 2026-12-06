import { notFound } from 'next/navigation';
import { HubShell } from '@/components/hub-shell';
import { PrintButton } from '@/components/print-button';
import { SignatureRecord } from '@/components/signature-record';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { signatureStatus } from '@/lib/labels';
import type { SignatureRequest } from '@/lib/types';
import { countersignDocument, voidDocument } from '../../../agreement-actions';

export const metadata = { title: 'Document' };

type Params = { club: string; personId: string; requestId: string };

export default async function AgreementPage({ params, searchParams }: PageProps<Params>) {
  const { club: slug, personId, requestId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const [requestResult, personResult] = await Promise.all([
    supabase.from('signature_requests').select('*').eq('org_id', club.id).eq('person_id', personId).eq('id', requestId).maybeSingle(),
    supabase.from('people').select('first_name, last_name').eq('id', personId).maybeSingle(),
  ]);
  const request = requestResult.data as SignatureRequest | null;
  if (!request) notFound();
  const person = personResult.data as { first_name: string; last_name: string } | null;
  const status = signatureStatus(request.status);
  const base = `/${club.slug}/people/${personId}`;
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="person_id" value={personId} />
      <input type="hidden" name="request_id" value={request.id} />
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={`${base}#agreements`}>{person ? `${person.first_name} ${person.last_name}` : 'Back'}</BackLink>
      <PageHeading eyebrow={person ? `${person.first_name} ${person.last_name}` : undefined} title={request.title}>
        <Pill tone={status.tone}>{status.label}</Pill>
        <PrintButton />
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="grid-sidebar">
        <Panel title="Document">
          <div className="panel-body">
            <SignatureRecord request={request} fileHref={`${base}/agreements/${request.id}/file`} />
          </div>
        </Panel>

        <div className="no-print">
          {request.status === 'awaiting_employer' && request.employer_intent && (
            <Panel title="Countersign" description="Sign for the club to complete the contract.">
              <form className="form panel-body" action={countersignDocument}>
                {hidden}
                <label className="checkbox">
                  <input type="checkbox" name="intent" required />
                  <span>{request.employer_intent}</span>
                </label>
                <Field label="Your full name">
                  <input name="full_name" autoComplete="name" minLength={3} maxLength={120} required />
                </Field>
                <button className="button accent" type="submit">Sign for {request.legal_entity}</button>
              </form>
            </Panel>
          )}
          {request.status !== 'voided' && (
            <Panel title="Withdraw" description="If it was sent in error or has been replaced. The record is kept.">
              <form className="form panel-body" action={voidDocument}>
                {hidden}
                <Field label="Reason">
                  <input name="reason" minLength={5} maxLength={500} required />
                </Field>
                <button className="button danger small" type="submit">Withdraw document</button>
              </form>
            </Panel>
          )}
        </div>
      </div>
    </HubShell>
  );
}
