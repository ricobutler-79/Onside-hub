import Link from 'next/link';
import { CalendarClock, Check, Clock, Download, Minus, Search, X } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { checkStatusLabels, formatDate, formatShortDate, personStatusLabels } from '@/lib/labels';
import type { CentralRecordRow, CheckStatus } from '@/lib/types';

export const metadata = { title: 'Central record' };

const statusIcon: Record<CheckStatus, { icon: typeof Check; tone: 'is-good' | 'is-bad' | 'is-na' }> = {
  verified: { icon: Check, tone: 'is-good' },
  not_required: { icon: Minus, tone: 'is-na' },
  needs_action: { icon: X, tone: 'is-bad' },
  requested: { icon: Clock, tone: 'is-na' },
  pending: { icon: Clock, tone: 'is-na' },
};

/** The register's columns: short name for the grid, full name for screen readers. */
const COLUMNS = [
  { short: 'ID', full: 'Identity' },
  { short: 'RTW', full: 'Right to work' },
  { short: 'DBS', full: 'DBS' },
  { short: 'Barred', full: 'Barred list' },
  { short: 'Abroad', full: 'Overseas check' },
  { short: 'Quals', full: 'Qualifications' },
  { short: 'Safeg.', full: 'Safeguarding training' },
  { short: 'First aid', full: 'First aid' },
] as const;

/**
 * One check: icon, short label (shown on phones, where there is no header row)
 * and, on wider screens, the date. Screen readers hear the full wording.
 */
function Cell({ column, status, date }: { column: (typeof COLUMNS)[number]; status: CheckStatus; date?: string | null }) {
  const { icon: Icon, tone } = statusIcon[status];
  return (
    <span className={`reg-cell ${tone}`} title={`${column.full}: ${checkStatusLabels[status]}${date ? `, ${formatDate(date)}` : ''}`}>
      <span className="passport-mini">
        <Icon size={13} aria-hidden="true" />
      </span>
      <span className="reg-label" aria-hidden="true">{column.short}</span>
      <span className="visually-hidden">{column.full}: {checkStatusLabels[status]}</span>
      {date && <small className="reg-date">{formatShortDate(date)}</small>}
    </span>
  );
}

/** Training is recorded as a date: a date means done. */
const trained = (date: string | null): CheckStatus => (date ? 'verified' : 'pending');

const done = (status: CheckStatus) => status === 'verified' || status === 'not_required';
/** The checks someone needs before they can start: ID, right to work and DBS. */
const startChecksDone = (r: CentralRecordRow) => done(r.identity_status) && done(r.right_to_work_status) && done(r.dbs_status);

const FILTERS = [
  { key: '', label: 'All' },
  { key: 'sort', label: 'To sort' },
  { key: 'clear', label: 'Can start' },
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
          <span>On the record</span>
          <strong>{all.length}</strong>
        </Link>
        <Link className="summary-tile is-good" href="?show=clear">
          <span>Can start</span>
          <strong>{clear}</strong>
        </Link>
        <Link className={`summary-tile ${toSort > 0 ? 'is-bad' : 'is-good'}`} href="?show=sort">
          <span>To sort</span>
          <strong>{toSort}</strong>
        </Link>
        <Link className={`summary-tile ${reviews > 0 ? 'is-warn' : 'is-good'}`} href="?show=review">
          <span>Review due (60 days)</span>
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
        <div className="list-count reg-legend">
          <span>{rows.length} of {all.length} staff</span>
          <span><span className="passport-mini is-good"><Check size={11} aria-hidden="true" /></span> done</span>
          <span><span className="passport-mini is-bad"><X size={11} aria-hidden="true" /></span> needs action</span>
          <span><span className="passport-mini is-na"><Clock size={11} aria-hidden="true" /></span> not yet</span>
          <span><span className="passport-mini is-na"><Minus size={11} aria-hidden="true" /></span> not required</span>
        </div>
        {rows.length === 0 ? (
          <p className="empty">{all.length === 0 ? 'No active staff yet.' : 'Nobody matches.'}</p>
        ) : (
          <div className="register">
            <div className="reg-row reg-head" aria-hidden="true">
              <span>Name</span>
              {COLUMNS.map((c) => <span key={c.short} title={c.full}>{c.short}</span>)}
            </div>
            <ul className="reg-list">
            {rows.map((r) => {
              const ready = startChecksDone(r);
              const due = reviewDue(r);
              return (
                <li key={r.person_id} className="reg-row">
                  <div className="reg-name">
                    <Link href={`/${club.slug}/people/${r.person_id}`}>{r.first_name} {r.last_name}</Link>
                    <small>
                      {[r.status !== 'active' && personStatusLabels[r.status], r.setting].filter(Boolean).join(' · ')}
                      {r.dbs_certificate && <span className="reg-dbs"> · DBS {r.dbs_certificate}</span>}
                    </small>
                    {(!ready || due) && (
                      <span className="reg-flags">
                        {!ready && <span className="pill bad">Start checks to sort</span>}
                        {due && (
                          <span className="pill warn">
                            <CalendarClock size={12} aria-hidden="true" /> Review {formatShortDate(r.next_review_on)}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  <div className="reg-checks">
                    <Cell column={COLUMNS[0]} status={r.identity_status} date={r.identity_checked_on} />
                    <Cell column={COLUMNS[1]} status={r.right_to_work_status} date={r.right_to_work_checked_on} />
                    <Cell column={COLUMNS[2]} status={r.dbs_status} date={r.dbs_checked_on} />
                    <Cell column={COLUMNS[3]} status={r.barred_list_status} date={r.barred_list_checked_on} />
                    <Cell column={COLUMNS[4]} status={r.overseas_status} />
                    <Cell column={COLUMNS[5]} status={r.qualifications_status} />
                    <Cell column={COLUMNS[6]} status={trained(r.safeguarding_training_on)} date={r.safeguarding_training_on} />
                    <Cell column={COLUMNS[7]} status={trained(r.first_aid_on)} date={r.first_aid_on} />
                  </div>
                </li>
              );
            })}
            </ul>
          </div>
        )}
      </Panel>
    </HubShell>
  );
}
