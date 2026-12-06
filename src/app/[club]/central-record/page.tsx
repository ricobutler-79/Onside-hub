import Link from 'next/link';
import { Check, Clock, Download, Minus, Search, X } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { checkStatusLabels, formatDate, personStatusLabels } from '@/lib/labels';
import type { CentralRecordRow, CheckStatus } from '@/lib/types';

export const metadata = { title: 'Central record' };

const statusIcon: Record<CheckStatus, { icon: typeof Check; tone: 'is-good' | 'is-bad' | 'is-na' }> = {
  verified: { icon: Check, tone: 'is-good' },
  not_required: { icon: Minus, tone: 'is-na' },
  needs_action: { icon: X, tone: 'is-bad' },
  requested: { icon: Clock, tone: 'is-na' },
  pending: { icon: Clock, tone: 'is-na' },
};

/** One check as an icon (with its wording for screen readers and on hover) and the date it was checked. */
function Status({ status, date }: { status: CheckStatus; date?: string | null }) {
  const { icon: Icon, tone } = statusIcon[status];
  return (
    <>
      <span className={`passport-mini ${tone}`} title={checkStatusLabels[status]}>
        <Icon size={14} aria-hidden="true" />
        <span className="visually-hidden">{checkStatusLabels[status]}</span>
      </span>
      {date && <small>{formatDate(date)}</small>}
    </>
  );
}

const done = (status: CheckStatus) => status === 'verified' || status === 'not_required';
/** The checks someone needs before they can start: ID, right to work and DBS. */
const startChecksDone = (r: CentralRecordRow) => done(r.identity_status) && done(r.right_to_work_status) && done(r.dbs_status);

const FILTERS = [
  { key: '', label: 'All' },
  { key: 'sort', label: 'To sort' },
  { key: 'clear', label: 'Start checks done' },
  { key: 'review', label: 'Review due' },
] as const;

export default async function CentralRecordPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const { data } = await supabase
    .from('central_record')
    .select('*')
    .eq('org_id', club.id)
    .neq('status', 'applicant')
    .order('last_name');
  const all = (data ?? []) as CentralRecordRow[];

  const inSixtyDays = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const reviewDue = (r: CentralRecordRow) => Boolean(r.next_review_on && r.next_review_on <= inSixtyDays);
  const clear = all.filter(startChecksDone).length;
  const toSort = all.length - clear;
  const reviews = all.filter(reviewDue).length;

  const show = FILTERS.find((f) => f.key === param(query.show))?.key ?? '';
  const search = (param(query.q) ?? '').slice(0, 80).trim().toLowerCase();
  const rows = all.filter((r) =>
    (show === '' || (show === 'sort' ? !startChecksDone(r) : show === 'clear' ? startChecksDone(r) : reviewDue(r)))
    && (!search || `${r.first_name} ${r.last_name}`.toLowerCase().includes(search)));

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

      <div className="summary-tiles four">
        <Link className="summary-tile" href="?">
          <span>Staff on the record</span>
          <strong>{all.length}</strong>
        </Link>
        <Link className="summary-tile is-good" href="?show=clear">
          <span>Start checks done</span>
          <strong>{clear}</strong>
        </Link>
        <Link className={`summary-tile ${toSort > 0 ? 'is-bad' : 'is-good'}`} href="?show=sort">
          <span>To sort</span>
          <strong>{toSort}</strong>
        </Link>
        <Link className={`summary-tile ${reviews > 0 ? 'is-warn' : 'is-good'}`} href="?show=review">
          <span>Review due within 60 days</span>
          <strong>{reviews}</strong>
        </Link>
      </div>

      <Panel title="Register">
        <div className="filter-bar">
          <form className="search-box" role="search">
            <Search size={16} aria-hidden="true" />
            <label className="visually-hidden" htmlFor="q">Search by name</label>
            <input id="q" name="q" type="search" defaultValue={param(query.q) ?? ''} placeholder="Search by name" maxLength={80} />
            {show && <input type="hidden" name="show" value={show} />}
          </form>
          <div className="chips" role="group" aria-label="Filter the register">
            {FILTERS.map((f) => (
              <Link key={f.key} className="chip" href={f.key ? `?show=${f.key}` : '?'} aria-current={show === f.key ? 'true' : undefined}>
                {f.label}
              </Link>
            ))}
          </div>
        </div>
        <p className="list-count">
          {rows.length} of {all.length} staff · tick = verified, cross = needs action, clock = not done yet, dash = not required
        </p>
        {rows.length === 0 ? (
          <p className="empty">{all.length === 0 ? 'No active staff yet.' : 'Nobody matches.'}</p>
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
                  <th>Safeguarding</th>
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
