import Link from 'next/link';
import { ChevronRight, IdCard, MailCheck, Plus, Search } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, PageHeading, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, isHr, requireMember } from '@/lib/auth';
import { personStatusLabels, workAreaLabels } from '@/lib/labels';
import { PassportIcons } from '@/components/staff-passport';
import { fullyCompliant, staffPassport } from '@/lib/compliance';
import type { CheckStatus, CheckType, Person, Qualification } from '@/lib/types';

export const metadata = { title: 'People' };

type Row = Person & {
  checks: { type: CheckType; status: CheckStatus; review_on: string | null }[];
  qualifications: Pick<Qualification, 'category' | 'title' | 'completed_on' | 'expires_on' | 'no_expiry'>[] | null;
  passport_exemptions: { item: string }[] | null;
};

export default async function PeoplePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, ADMIN_ROLES);

  const search = param(query.q)?.slice(0, 80) ?? '';
  const status = ['active', 'applicant', 'left'].find((v) => v === param(query.status)) ?? '';
  const passport = ['ok', 'gaps'].find((v) => v === param(query.passport)) ?? '';
  const setting = param(query.setting)?.slice(0, 80) ?? '';

  let request = supabase
    .from('people')
    .select('id, first_name, last_name, job_title, email, status, work_area, setting, start_date, checks ( type, status, review_on ), qualifications ( category, title, completed_on, expires_on, no_expiry ), passport_exemptions ( item )')
    .eq('org_id', club.id)
    .order('first_name')
    .order('last_name')
    .limit(500);
  if (search) {
    // Strip characters that have meaning in PostgREST filter syntax.
    const term = search.replace(/[%,()*\\]/g, ' ').trim();
    if (term) request = request.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%`);
  }
  const { data } = await request;
  const today = new Date().toISOString().slice(0, 10);
  const everyone = ((data ?? []) as unknown as Row[]).map((person) => {
    const items = staffPassport(person, person.checks, person.qualifications ?? [], today, (person.passport_exemptions ?? []).map((e) => e.item));
    return { person, items, ok: fullyCompliant(items), gaps: items.filter((i) => !i.ok).length };
  });

  // Counts for the tiles (current staff), then the filters chosen in the address bar.
  const staff = everyone.filter((e) => e.person.status === 'active');
  const compliant = staff.filter((e) => e.ok).length;
  const applicants = everyone.filter((e) => e.person.status === 'applicant').length;
  const settings = [...new Set(everyone.map((e) => e.person.setting).filter((v): v is string => Boolean(v)))].sort();
  const people = everyone.filter((e) =>
    (!status || e.person.status === status)
    && (!passport || (passport === 'ok' ? e.ok : !e.ok))
    && (!setting || e.person.setting === setting));

  /** Link to this page with some filters changed (empty value clears one). */
  const filtered = (changes: Record<string, string>) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ q: search, status, passport, setting, ...changes })) if (value) next.set(key, value);
    const text = next.toString();
    return `/${club.slug}/people${text ? `?${text}` : ''}`;
  };
  const chip = (label: string, changes: Record<string, string>, active: boolean) => (
    <Link className="chip" href={filtered(changes)} aria-current={active ? 'true' : undefined}>{label}</Link>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people" root>
      <PageHeading eyebrow="Your team" title="People" description="Staff and applicants, with their passport at a glance.">
        {isHr(role) && (
          <Link className="button secondary" href={`/${club.slug}/people/details-check`}>
            <MailCheck size={16} aria-hidden="true" />
            Details check
          </Link>
        )}
        {isHr(role) && (
          <Link className="button secondary" href={`/${club.slug}/people/school-checks`}>
            <IdCard size={16} aria-hidden="true" />
            School ID checks
          </Link>
        )}
        <Link className="button secondary" href={`/${club.slug}/people/new`}>
          <Plus size={16} aria-hidden="true" />
          Add person
        </Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="summary-tiles four">
        <Link className="summary-tile" href={filtered({ status: 'active', passport: '' })}>
          <span>Current staff</span>
          <strong>{staff.length}</strong>
        </Link>
        <Link className="summary-tile is-good" href={filtered({ status: 'active', passport: 'ok' })}>
          <span>Fully compliant</span>
          <strong>{compliant}</strong>
        </Link>
        <Link className={`summary-tile ${staff.length - compliant > 0 ? 'is-bad' : 'is-good'}`} href={filtered({ status: 'active', passport: 'gaps' })}>
          <span>Passport gaps</span>
          <strong>{staff.length - compliant}</strong>
        </Link>
        <Link className="summary-tile is-ready" href={filtered({ status: 'applicant', passport: '' })}>
          <span>Applicants</span>
          <strong>{applicants}</strong>
        </Link>
      </div>

      <section className="panel">
        <div className="filter-bar">
          <form className="search-box" role="search" action={`/${club.slug}/people`}>
            <Search size={16} aria-hidden="true" />
            <label className="visually-hidden" htmlFor="q">Search name or email</label>
            <input id="q" name="q" type="search" defaultValue={search} placeholder="Search name or email" />
            {status && <input type="hidden" name="status" value={status} />}
            {passport && <input type="hidden" name="passport" value={passport} />}
            {setting && <input type="hidden" name="setting" value={setting} />}
          </form>
          <div className="chips" role="group" aria-label="Status">
            {chip('All', { status: '' }, !status)}
            {chip('Staff', { status: 'active' }, status === 'active')}
            {chip('Applicants', { status: 'applicant' }, status === 'applicant')}
            {chip('Left', { status: 'left' }, status === 'left')}
          </div>
          <div className="chips" role="group" aria-label="Passport">
            {chip('Any passport', { passport: '' }, !passport)}
            {chip('Compliant', { passport: 'ok' }, passport === 'ok')}
            {chip('Gaps', { passport: 'gaps' }, passport === 'gaps')}
          </div>
          {settings.length > 1 && (
            <div className="chips scroll" role="group" aria-label="Setting">
              {chip('All settings', { setting: '' }, !setting)}
              {settings.map((name) => <span className="contents" key={name}>{chip(name, { setting: name }, setting === name)}</span>)}
            </div>
          )}
        </div>

        <p className="list-count">
          {people.length} {people.length === 1 ? 'person' : 'people'}
          {(search || status || passport || setting) && <> · <Link href={`/${club.slug}/people`}>Clear filters</Link></>}
        </p>

        {people.length === 0 ? (
          <p className="empty">No one matches. Try different filters, or add someone.</p>
        ) : (
          <ul className="person-list">
            {people.map(({ person, items, ok, gaps }) => (
              <li key={person.id}>
                <Link className={`person-row ${ok ? 'is-good' : 'is-bad'}`} href={`/${club.slug}/people/${person.id}`}>
                  <span className="avatar" aria-hidden="true">{person.first_name.charAt(0)}{person.last_name.charAt(0)}</span>
                  <span className="person-main">
                    <strong>{person.first_name} {person.last_name}</strong>
                    <small>
                      {[person.job_title ?? (person.work_area ? workAreaLabels[person.work_area] : null), person.setting].filter(Boolean).join(' · ') || '—'}
                      {person.status !== 'active' && ` · ${personStatusLabels[person.status]}`}
                    </small>
                  </span>
                  <PassportIcons items={items} />
                  <span className="person-state">{ok ? 'Compliant' : `${gaps} to sort`}</span>
                  <ChevronRight className="person-arrow" size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </HubShell>
  );
}
