import Link from 'next/link';
import { CalendarClock, Check, ChevronRight, Clock, Download, Minus, Search, X } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { PageHeading, param, type PageProps } from '@/components/ui';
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
  { short: 'ID', head: 'ID', full: 'Identity' },
  { short: 'RTW', head: 'Right to work', full: 'Right to work' },
  { short: 'DBS', head: 'DBS', full: 'DBS' },
  { short: 'Barred', head: 'Barred list', full: 'Barred list' },
  { short: 'Overseas', head: 'Overseas', full: 'Overseas check' },
  { short: 'Quals', head: 'Qualifications', full: 'Qualifications' },
  { short: 'Safeguard', head: 'Safeguarding', full: 'Safeguarding training' },
  { short: 'First aid', head: 'First aid', full: 'First aid' },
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
/** Plain words for the start checks still missing. */
const missingStartChecks = (r: CentralRecordRow) => [
  !done(r.identity_status) && 'ID',
  !done(r.right_to_work_status) && 'right to work',
  !done(r.dbs_status) && 'DBS',
].filter((v): v is string => Boolean(v));

const FILTERS = [
  { key: '', label: 'Everyone' },
  { key: 'sort', label: 'Needs start checks' },
  { key: 'clear', label: 'Ready to work' },
  { key: 'review', label: 'Review due' },
] as const;

const initials = (r: CentralRecordRow) => `${r.first_name.charAt(0)}${r.last_name.charAt(0)}`.toUpperCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function CentralRecordPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const { data } = await supabase
    .from('central_record')
    .select('*')
    .eq('org_id', club.id)
    .neq('status', 'applicant')
    .order('first_name')
    .order('last_name');
  const all = (data ?? []) as CentralRecordRow[];

  const inSixtyDays = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const reviewDue = (r: CentralRecordRow) => Boolean(r.next_review_on && r.next_review_on <= inSixtyDays);
  const ready = all.filter(startChecksDone).length;
  const toSort = all.length - ready;
  const reviews = all.filter(reviewDue).length;

  const show = FILTERS.find((f) => f.key === param(query.show))?.key ?? '';
  const rawSearch = (param(query.q) ?? '').slice(0, 80).trim();
  const search = rawSearch.toLowerCase();
  const rows = all.filter((r) =>
    (show === '' || (show === 'sort' ? !startChecksDone(r) : show === 'clear' ? startChecksDone(r) : reviewDue(r)))
    && (!search || `${r.first_name} ${r.last_name}`.toLowerCase().includes(search)));

  // Everyone view: people who need something first, then everyone who is ready.
  const attention = rows.filter((r) => !startChecksDone(r) || reviewDue(r));
  const groups = show === ''
    ? [
        { key: 'attention', title: 'Needs attention', rows: attention },
        { key: 'ready', title: 'Ready to work', rows: rows.filter((r) => !attention.includes(r)) },
      ].filter((g) => g.rows.length > 0)
    : [{ key: show, title: FILTERS.find((f) => f.key === show)?.label ?? '', rows }];

  const filterHref = (key: string) => {
    const next = new URLSearchParams();
    if (key) next.set('show', key);
    if (rawSearch) next.set('q', rawSearch);
    const qs = next.toString();
    return qs ? `?${qs}` : '?';
  };

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="central-record">
      <PageHeading
        tone="neutral"
        eyebrow="Compliance"
        title="Central record"
        description="Safeguarding checks for every member of staff. Your own register; it doesn’t replace a school’s single central record."
      >
        <Link className="button secondary" href={`/${club.slug}/central-record/export`} prefetch={false}>
          <Download size={16} aria-hidden="true" />
          Download CSV
        </Link>
      </PageHeading>

      <section className="cr-overview" aria-label="Summary">
        <div className="cr-ready">
          <span className="cr-ready-figure">{ready}</span>
          <div>
            <strong>ready to work</strong>
            <span>
              {toSort === 0 ? `All ${all.length} staff` : `Out of ${all.length} staff`} have ID, right to work and DBS checked
            </span>
          </div>
          <meter className="progress" min={0} max={Math.max(all.length, 1)} value={ready}
            aria-label={`${ready} of ${all.length} staff ready to work`} />
        </div>
        <div className="cr-actions">
          {toSort > 0 ? (
            <Link className="cr-action is-bad" href="?show=sort">
              <X size={18} aria-hidden="true" />
              <span><strong>{plural(toSort, 'person needs', 'people need')}</strong> start checks</span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          ) : (
            <span className="cr-action is-good">
              <Check size={18} aria-hidden="true" />
              <span><strong>Everyone</strong> has their start checks</span>
            </span>
          )}
          {reviews > 0 ? (
            <Link className="cr-action is-warn" href="?show=review">
              <CalendarClock size={18} aria-hidden="true" />
              <span><strong>{plural(reviews, 'review', 'reviews')}</strong> due in the next 60 days</span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          ) : (
            <span className="cr-action is-good">
              <Check size={18} aria-hidden="true" />
              <span><strong>No reviews</strong> due in the next 60 days</span>
            </span>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="filter-bar">
          <form className="search-box" role="search">
            <Search size={16} aria-hidden="true" />
            <label className="visually-hidden" htmlFor="q">Search by name</label>
            <input id="q" name="q" type="search" defaultValue={rawSearch} placeholder="Search by name" maxLength={80} />
            {show && <input type="hidden" name="show" value={show} />}
          </form>
          <div className="chips" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <Link key={f.key} className="chip" href={filterHref(f.key)} aria-current={show === f.key ? 'true' : undefined}>
                {f.label}
              </Link>
            ))}
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="empty">
            {all.length === 0 ? 'No staff on the record yet.' : search ? `No one called “${rawSearch}”.` : 'No one here. Good news.'}
          </p>
        ) : (
          <div className="register">
            <div className="reg-row reg-head" aria-hidden="true">
              <span>Name</span>
              {COLUMNS.map((c) => <span key={c.short} title={c.full}>{c.head}</span>)}
            </div>
            {groups.map((group) => (
              <div key={group.key} className="reg-group">
                <h2 className="reg-group-title">
                  {group.title} <span>{group.rows.length}</span>
                </h2>
                <ul className="reg-list">
                  {group.rows.map((r) => {
                    const isReady = startChecksDone(r);
                    const due = reviewDue(r);
                    const missing = missingStartChecks(r);
                    return (
                      <li key={r.person_id} className={`reg-row ${isReady ? 'is-ready' : 'is-blocked'}`}>
                        <Link className="reg-name" href={`/${club.slug}/people/${r.person_id}`}>
                          <span className="avatar" aria-hidden="true">{initials(r)}</span>
                          <span className="reg-who">
                            <strong>{r.first_name} {r.last_name}</strong>
                            <small>
                              {[r.status !== 'active' && personStatusLabels[r.status], r.setting].filter(Boolean).join(' · ') || '—'}
                            </small>
                            <span className="reg-state">
                              {!isReady && <span className="is-bad"><X size={13} aria-hidden="true" /> Needs {missing.join(', ')}</span>}
                              {isReady && group.key !== 'ready' && group.key !== 'clear' && (
                                <span className="is-good"><Check size={13} aria-hidden="true" /> Ready to work</span>
                              )}
                              {due && (
                                <span className="is-warn">
                                  <CalendarClock size={13} aria-hidden="true" /> Review by {formatShortDate(r.next_review_on)}
                                </span>
                              )}
                            </span>
                          </span>
                        </Link>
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
            ))}
          </div>
        )}
      </section>
    </HubShell>
  );
}
