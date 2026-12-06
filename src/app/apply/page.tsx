import Link from 'next/link';
import { ApplicantShell } from '@/components/applicant-shell';
import { PageHeading, Panel, Pill } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { formatDate, formatDays, formatMonth, formatPounds, signatureStatus } from '@/lib/labels';
import type { SignatureRequest } from '@/lib/types';
import { formStatus, type FormStatus } from '@/lib/form-status';

export const metadata = { title: 'Your applications' };

type Row = { id: string; role_title: string; club_name: string; status: FormStatus; updated_at: string };

type StatementRow = { id: string; month: string; version: number; school_share_pence: number; published_at: string; site: string };

type DocRow = Pick<SignatureRequest, 'id' | 'title' | 'legal_entity' | 'status' | 'sent_at'>;

export default async function ApplicantHomePage() {
  const { supabase, email } = await requireApplicant();
  const [formsResult, docsResult, leaveResult, statementsResult, shiftsResult] = await Promise.all([
    supabase.from('application_forms').select('id, role_title, club_name, status, updated_at')
      .order('created_at', { ascending: false }),
    supabase.from('signature_requests').select('id, title, legal_entity, status, sent_at')
      .neq('status', 'voided').order('sent_at', { ascending: false }),
    supabase.from('leave_balances').select('remaining_days').gte('ends_on', new Date().toISOString().slice(0, 10)).limit(1),
    // school contacts: their site's published profit share statements (current versions)
    supabase.from('profit_statements').select('id, month, version, school_share_pence, published_at, snapshot->>site')
      .is('superseded_at', null).order('month', { ascending: false }).limit(36),
    supabase.from('shifts').select('id', { count: 'exact', head: true })
      .eq('status', 'planned').gte('shift_date', new Date().toISOString().slice(0, 10)),
  ]);
  const upcomingShifts = shiftsResult.count ?? 0;
  const statements = (statementsResult.data ?? []) as StatementRow[];
  const leave = (leaveResult.data ?? [])[0] as { remaining_days: number } | undefined;
  const forms = (formsResult.data ?? []) as Row[];
  const documents = (docsResult.data ?? []) as DocRow[];
  const toSign = documents.filter((d) => d.status === 'awaiting_employee').length;

  return (
    <ApplicantShell email={email}>
      <PageHeading eyebrow="Onside portal" title={statements.length && !forms.length && !documents.length ? 'Your profit share statements' : 'Your applications and documents'}>
        {upcomingShifts > 0 && <Link className="button secondary" href="/apply/rota">Your shifts · {upcomingShifts} coming up</Link>}
        {leave && <Link className="button secondary" href="/apply/leave">Annual leave · {formatDays(leave.remaining_days)} left</Link>}
      </PageHeading>
      {documents.length > 0 && (
        <Panel title={toSign ? `${toSign} document${toSign === 1 ? '' : 's'} to sign` : 'Your documents'}>
          <table className="table">
            <tbody>
              {documents.map((d) => {
                const status = signatureStatus(d.status);
                return (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/apply/sign/${d.id}`}>{d.title}</Link>
                      <small>{d.legal_entity} · sent {formatDate(d.sent_at)}</small>
                    </td>
                    <td>
                      <Pill tone={d.status === 'awaiting_employee' ? 'warn' : status.tone}>
                        {d.status === 'awaiting_employee' ? 'Please sign' : status.label}
                      </Pill>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
      {statements.length > 0 && (
        <Panel title="Profit share statements" description="Published statements for your school. Print or save any of them as a PDF.">
          <table className="table">
            <tbody>
              {statements.map((st) => (
                <tr key={st.id}>
                  <td>
                    <Link href={`/apply/statements/${st.id}`}>{st.site} · {formatMonth(st.month)}</Link>
                    <small>Issued {formatDate(st.published_at)}{st.version > 1 ? ` · revised (v${st.version})` : ''}</small>
                  </td>
                  <td>School share {formatPounds(st.school_share_pence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {(forms.length > 0 || (!leave && documents.length === 0 && statements.length === 0)) && (
        <Panel title={forms.length ? 'Your applications' : 'Nothing here yet'}>
          {forms.length === 0 ? (
            <p className="empty">
              There isn’t an application linked to {email}. If you were expecting one, contact the club that invited you.
            </p>
          ) : (
            <table className="table">
              <tbody>
                {forms.map((f) => {
                  const status = formStatus(f.status);
                  return (
                    <tr key={f.id}>
                      <td>
                        <Link href={`/apply/${f.id}`}>{f.role_title}</Link>
                        <small>{f.club_name} · updated {formatDate(f.updated_at)}</small>
                      </td>
                      <td><Pill tone={status.tone}>{status.applicantLabel}</Pill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
      )}
    </ApplicantShell>
  );
}
