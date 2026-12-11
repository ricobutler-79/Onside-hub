import Link from 'next/link';
import {
  CalendarClock, Check, ChevronRight, Clock, FileCheck2, FileWarning, Minus, Search, ShieldCheck, X,
} from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { PageHeading, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { recordChecks, recordGaps, type RecordCheck } from '@/lib/central-record';
import { checkStatusLabels, formatDate, formatShortDate, personStatusLabels, workAreaLabels } from '@/lib/labels';
import type { CentralRecordRow, CheckStatus } from '@/lib/types';

export const metadata = { title: 'Central record' };

const statusIcon: Record<CheckStatus, { icon: typeof Check; tone: 'is-good' | 'is-bad' | 'is-na' }> = {
  verified: { icon: Check, tone: 'is-good' },
  not_required: { icon: Minus, tone: 'is-na' },
  needs_action: { icon: X, tone: 'is-bad' },
  requested: { icon: Clock, tone: 'is-na' },
  pending: { icon: Clock, tone: 'is-na' },
};

/** One check in the grid: icon, short label on phones, date on wide screens. */
function Cell({ check }: { check: RecordCheck }) {
  const { icon: Icon, tone } = statusIcon[check.status];
  const hover = [check.full, checkStatusLabels[check.status], check.date && formatDate(check.date), check.detail]
    .filter(Boolean).join(' · ');
  return (
    <span className={`reg-cell ${tone}`} title={hover}>
      <span className="passport-mini">
        <Icon size={13} aria-hidden="true" />
      </span>
      <span className="reg-label" aria-hidden="true">{check.short}</span>
      <span className="visually-hidden">{check.full}: {checkStatusLabels[check.status]}</span>
      {check.date && <small className="reg-date">{formatShortDate(check.date)}</small>}
    </span>
  );
}

/** Everything on the record for one person: what Ofsted ask to see. */
function FullRecord({ row, checks, qualifications }: {
  row: CentralRecordRow;
  checks: RecordCheck[];
  qualifications: { title: string; level: string | null; completed_on: string | null }[];
}) {
  const fact = (label: string, value: string | null | undefined) => (
    <div>
      <dt>{label}</dt>
      <dd className={value ? undefined : 'is-missing'}>{value || 'Not recorded'}</dd>
    </div>
  );
  return (
    <details className="reg-more">
      <summary>Full record</summary>
      <div className="reg-more-body">
        <dl className="reg-facts">
          {fact('Full name', `${row.first_name} ${row.last_name}`)}
          {fact('Date of birth', row.date_of_birth && formatDate(row.date_of_birth))}
          {fact('Home address', row.home_address)}
          {fact('Role', row.job_title ?? (row.work_area ? workAreaLabels[row.work_area] : null))}
          {fact('Setting', row.setting)}
          {fact('Start date', row.start_date && formatDate(row.start_date))}
        </dl>
        <ul className="reg-details">
          {checks.map((c) => {
            const { icon: Icon, tone } = statusIcon[c.status];
            return (
              <li key={c.key} className={tone}>
                <span className="passport-mini"><Icon size={13} aria-hidden="true" /></span>
                <div>
                  <strong>{c.full}</strong>
                  <span>
                    {checkStatusLabels[c.status]}
                    {c.date && ` · ${formatDate(c.date)}`}
                  </span>
                  {c.detail && <span>{c.detail}</span>}
                  {c.by && <small>Verified by {c.by}</small>}
                  {c.gap && <small className="is-missing">{c.gap}</small>}
                </div>
              </li>
            );
          })}
        </ul>
        {qualifications.length > 0 && (
          <p className="small">
            <strong>Qualifications held: </strong>
            {qualifications.map((q) => [q.title, q.level, q.completed_on && formatShortDate(q.completed_on)].filter(Boolean).join(', ')).join(' · ')}
          </p>
        )}
      </div>
    </details>
  );
}

/** The checks someone needs before they can start: ID, right to work and DBS. */
const done = (status: CheckStatus) => status === 'verified' || status === 'not_required';
const startChecksDone = (r: CentralRecordRow) => done(r.identity_status) && done(r.right_to_work_status) && done(r.dbs_status);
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
  { key: 'gaps', label: 'Details missing' },
] as const;

const initials = (r: CentralRecordRow) => `${r.first_name.charAt(0)}${r.last_name.charAt(0)}`.toUpperCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Qualification = {
  person_id: string;
  category: string | null;
  title: string;
  level: string | null;
  completed_on: string | null;
  expires_on: string | null;
  no_expiry: boolean;
};

export default async function CentralRecordPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const [recordResult, qualificationsResult, exemptionsResult] = await Promise.all([
    supabase.from('central_record').select('*').eq('org_id', club.id).neq('status', 'applicant')
      .order('first_name').order('last_name'),
    supabase.from('qualifications').select('person_id, category, title, level, completed_on, expires_on, no_expiry')
      .eq('org_id', club.id).order('completed_on', { ascending: false, nullsFirst: false }),
    supabase.from('passport_exemptions').select('person_id, item').eq('org_id', club.id),
  ]);
  const qualificationsByPerson = new Map<string, Qualification[]>();
  for (const q of (qualificationsResult.data ?? []) as Qualification[]) {
    qualificationsByPerson.set(q.person_id, [...(qualificationsByPerson.get(q.person_id) ?? []), q]);
  }
  const exemptionsByPerson = new Map<string, string[]>();
  for (const e of (exemptionsResult.data ?? []) as { person_id: string; item: string }[]) {
    exemptionsByPerson.set(e.person_id, [...(exemptionsByPerson.get(e.person_id) ?? []), e.item]);
  }

  const today = new Date().toISOString().slice(0, 10);
  const inSixtyDays = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const all = ((recordResult.data ?? []) as CentralRecordRow[]).map((row) => {
    const checks = recordChecks(
      row, qualificationsByPerson.get(row.person_id) ?? [], exemptionsByPerson.get(row.person_id) ?? [], today, formatDate,
    );
    return {
      row,
      checks,
      gaps: recordGaps(row, checks),
      ready: startChecksDone(row),
      due: Boolean(row.next_review_on && row.next_review_on <= inSixtyDays),
    };
  });
  type Entry = (typeof all)[number];

  const ready = all.filter((e) => e.ready).length;
  const toSort = all.length - ready;
  const reviews = all.filter((e) => e.due).length;
  const incomplete = all.filter((e) => e.gaps.length > 0).length;

  const show = FILTERS.find((f) => f.key === param(query.show))?.key ?? '';
  const rawSearch = (param(query.q) ?? '').slice(0, 80).trim();
  // "Missing" filter: people whose check of one type isn't done (not verified and not marked not required).
  const isMissing = (c: RecordCheck) => c.status !== 'verified' && c.status !== 'not_required';
  const checkTypes = all[0]?.checks ?? [];
  const missingParam = param(query.missing);
  const missing = checkTypes.find((c) => c.key === missingParam)?.key ?? '';
  const missingCount = (key: string) => all.filter((e) => e.checks.some((c) => c.key === key && isMissing(c))).length;
  const search = rawSearch.toLowerCase();
  const matches = (e: Entry) =>
    show === '' ? true
      : show === 'sort' ? !e.ready
        : show === 'clear' ? e.ready
          : show === 'review' ? e.due
            : e.gaps.length > 0;
  const rows = all.filter((e) => matches(e)
    && (!missing || e.checks.some((c) => c.key === missing && isMissing(c)))
    && (!search || `${e.row.first_name} ${e.row.last_name}`.toLowerCase().includes(search)));

  // Everyone view: people who need something first, then everyone who is ready.
  const attention = rows.filter((e) => !e.ready || e.due);
  const missingLabel = checkTypes.find((c) => c.key === missing)?.full;
  const groups = missing
    ? [{ key: `missing-${missing}`, title: `Missing: ${missingLabel ?? ''}`, rows }]
    : show === ''
    ? [
        { key: 'attention', title: 'Needs attention', rows: attention },
        { key: 'ready', title: 'Ready to work', rows: rows.filter((e) => !attention.includes(e)) },
      ].filter((g) => g.rows.length > 0)
    : [{ key: show, title: FILTERS.find((f) => f.key === show)?.label ?? '', rows }];
  const headings = all[0]?.checks ?? [];

  const filterHref = (key: string, missingKey: string = missing) => {
    const next = new URLSearchParams();
    if (key) next.set('show', key);
    if (missingKey) next.set('missing', missingKey);
    if (rawSearch) next.set('q', rawSearch);
    const qs = next.toString();
    return qs ? `?${qs}` : '?';
  };

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="central-record" root>
      <PageHeading
        tone="neutral"
        eyebrow="Compliance"
        title="Central record"
      >
        <Link className="button secondary" href={`/${club.slug}/central-record/dbs-register`}>
          <ShieldCheck size={16} aria-hidden="true" />
          DBS register for schools
        </Link>
        <Link className="button secondary" href={`/${club.slug}/central-record/report`}>
          <FileCheck2 size={16} aria-hidden="true" />
          Show to an agency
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
          {incomplete > 0 ? (
            <Link className="cr-action is-warn" href="?show=gaps">
              <FileWarning size={18} aria-hidden="true" />
              <span><strong>{plural(incomplete, 'record', 'records')}</strong> missing details Ofsted look for</span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          ) : (
            <span className="cr-action is-good">
              <Check size={18} aria-hidden="true" />
              <span><strong>Every record</strong> has the details Ofsted look for</span>
            </span>
          )}
          {reviews > 0 && (
            <Link className="cr-action is-warn" href="?show=review">
              <CalendarClock size={18} aria-hidden="true" />
              <span><strong>{plural(reviews, 'review', 'reviews')}</strong> due in the next 60 days</span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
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
            {missing && <input type="hidden" name="missing" value={missing} />}
          </form>
          <div className="chips" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <Link key={f.key} className="chip" href={filterHref(f.key)} aria-current={show === f.key ? 'true' : undefined}>
                {f.label}
              </Link>
            ))}
          </div>
        </div>
        <div className="cr-missing" role="group" aria-label="Missing">
          <span>Missing</span>
          <Link className="chip" href={filterHref(show, '')} aria-current={!missing ? 'true' : undefined}>Any</Link>
          {checkTypes.map((c) => {
            const n = missingCount(c.key);
            return n > 0 ? (
              <Link key={c.key} className="chip" href={filterHref(show, c.key)} aria-current={missing === c.key ? 'true' : undefined} title={c.full}>
                {c.head} <b>{n}</b>
              </Link>
            ) : null;
          })}
        </div>

        {rows.length === 0 ? (
          <p className="empty">
            {all.length === 0 ? 'No staff on the record yet.' : search ? `No one called “${rawSearch}”.` : 'No one here. Good news.'}
          </p>
        ) : (
          <div className="register">
            <div className="reg-row reg-head" aria-hidden="true">
              <span>Name</span>
              {headings.map((c) => <span key={c.key} title={c.full}>{c.head}</span>)}
            </div>
            {groups.map((group) => (
              <div key={group.key} className="reg-group">
                <h2 className="reg-group-title">
                  {group.title} <span>{group.rows.length}</span>
                </h2>
                <ul className="reg-list">
                  {group.rows.map(({ row: r, checks, gaps, ready: isReady, due }) => (
                    <li key={r.person_id} className={`reg-row ${isReady ? 'is-ready' : 'is-blocked'}`}>
                      <Link className="reg-name" href={`/${club.slug}/people/${r.person_id}`}>
                        <span className="avatar" aria-hidden="true">{initials(r)}</span>
                        <span className="reg-who">
                          <strong>{r.first_name} {r.last_name}</strong>
                          <small>
                            {[r.status !== 'active' && personStatusLabels[r.status], r.job_title, r.setting].filter(Boolean).join(' · ') || '—'}
                          </small>
                          <span className="reg-state">
                            {!isReady && <span className="is-bad"><X size={13} aria-hidden="true" /> Needs {missingStartChecks(r).join(', ')}</span>}
                            {isReady && group.key !== 'ready' && group.key !== 'clear' && (
                              <span className="is-good"><Check size={13} aria-hidden="true" /> Ready to work</span>
                            )}
                            {due && (
                              <span className="is-warn">
                                <CalendarClock size={13} aria-hidden="true" /> Review by {formatShortDate(r.next_review_on)}
                              </span>
                            )}
                            {gaps.length > 0 && (
                              <span className="is-warn" title={gaps.join('; ')}>
                                <FileWarning size={13} aria-hidden="true" /> {plural(gaps.length, 'detail', 'details')} missing
                              </span>
                            )}
                          </span>
                        </span>
                      </Link>
                      <div className="reg-checks">
                        {checks.map((c) => <Cell key={c.key} check={c} />)}
                      </div>
                      <FullRecord row={r} checks={checks} qualifications={qualificationsByPerson.get(r.person_id) ?? []} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </HubShell>
  );
}
