import Link from 'next/link';
import { Download } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { PageHeading, Panel, Pill, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { checkStatusLabels, checkTone, formatDate, personStatusLabels } from '@/lib/labels';
import type { CentralRecordRow, CheckStatus } from '@/lib/types';

export const metadata = { title: 'Central record' };

function Status({ status, date }: { status: CheckStatus; date?: string | null }) {
  return (
    <>
      <Pill tone={checkTone(status)}>{checkStatusLabels[status]}</Pill>
      {date && <small>{formatDate(date)}</small>}
    </>
  );
}

export default async function CentralRecordPage({ params }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const { data } = await supabase
    .from('central_record')
    .select('*')
    .eq('org_id', club.id)
    .neq('status', 'applicant')
    .order('last_name');
  const rows = (data ?? []) as CentralRecordRow[];

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="central-record">
      <PageHeading
        tone="neutral"
        eyebrow="Compliance"
        title="Central record"
        description="Your own register of checks for staff. It does not replace a school’s single central record, but you can share it with schools."
      >
        <Link className="button secondary" href={`/${club.slug}/central-record/export`} prefetch={false}>
          <Download size={16} aria-hidden="true" />
          Download CSV
        </Link>
      </PageHeading>

      <Panel title={`${rows.length} staff`}>
        {rows.length === 0 ? (
          <p className="empty">No active staff yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Identity</th>
                  <th>Right to work</th>
                  <th>DBS</th>
                  <th>Barred list</th>
                  <th>Overseas</th>
                  <th>Qualifications</th>
                  <th>Safeguarding training</th>
                  <th>First aid</th>
                  <th>Next review</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.person_id}>
                    <td>
                      <Link href={`/${club.slug}/people/${r.person_id}`}>
                        {r.first_name} {r.last_name}
                      </Link>
                      <small>
                        {personStatusLabels[r.status]}
                        {r.setting && ` · ${r.setting}`}
                      </small>
                    </td>
                    <td><Status status={r.identity_status} date={r.identity_checked_on} /></td>
                    <td><Status status={r.right_to_work_status} date={r.right_to_work_checked_on} /></td>
                    <td>
                      <Status status={r.dbs_status} date={r.dbs_checked_on} />
                      {r.dbs_certificate && <small>{r.dbs_certificate}</small>}
                    </td>
                    <td><Status status={r.barred_list_status} date={r.barred_list_checked_on} /></td>
                    <td><Status status={r.overseas_status} /></td>
                    <td><Status status={r.qualifications_status} /></td>
                    <td>{formatDate(r.safeguarding_training_on)}</td>
                    <td>{formatDate(r.first_aid_on)}</td>
                    <td>{formatDate(r.next_review_on)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </HubShell>
  );
}
