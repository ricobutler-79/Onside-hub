import Link from 'next/link';
import { Plus } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { checkTone, formatDate, personStatusLabels, workAreaLabels } from '@/lib/labels';
import { PassportIcons } from '@/components/staff-passport';
import { staffPassport } from '@/lib/compliance';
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
  const status = param(query.status);

  let request = supabase
    .from('people')
    .select('id, first_name, last_name, job_title, email, status, work_area, setting, start_date, checks ( type, status, review_on ), qualifications ( category, title, completed_on, expires_on, no_expiry ), passport_exemptions ( item )')
    .eq('org_id', club.id)
    .order('last_name')
    .order('first_name')
    .limit(500);
  if (status === 'applicant' || status === 'active' || status === 'left') request = request.eq('status', status);
  if (search) {
    // Strip characters that have meaning in PostgREST filter syntax.
    const term = search.replace(/[%,()*\\]/g, ' ').trim();
    if (term) request = request.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,email.ilike.%${term}%`);
  }
  const { data } = await request;
  const people = (data ?? []) as unknown as Row[];
  const today = new Date().toISOString().slice(0, 10);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <PageHeading
        eyebrow="Recruitment & People"
        title="People"
        description="Everyone who works for you or has applied, with their safer-recruitment checks."
      >
        <Link className="button secondary" href={`/${club.slug}/people/new`}>
          <Plus size={16} aria-hidden="true" />
          Add person
        </Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel
        title={`${people.length} ${people.length === 1 ? 'person' : 'people'}`}
        actions={
          <form className="button-row" role="search">
            <label className="visually-hidden" htmlFor="q">Search</label>
            <input id="q" name="q" type="search" defaultValue={search} placeholder="Search name or email" />
            <label className="visually-hidden" htmlFor="status">Status</label>
            <select id="status" name="status" defaultValue={status ?? ''}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="applicant">Applicants</option>
              <option value="left">Left</option>
            </select>
            <button className="button secondary small" type="submit">Filter</button>
          </form>
        }
      >
        {people.length === 0 ? (
          <p className="empty">No one matches. Try a different search, or add someone.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Status</th>
                  <th>Role</th>
                  <th>Passport</th>
                  <th>Checks complete</th>
                  <th>Next review</th>
                </tr>
              </thead>
              <tbody>
                {people.map((person) => {
                  const done = person.checks.filter((c) => checkTone(c.status) === 'good').length;
                  const needsAction = person.checks.some((c) => c.status === 'needs_action');
                  const nextReview = person.checks
                    .map((c) => c.review_on)
                    .filter((d): d is string => Boolean(d))
                    .sort()[0];
                  return (
                    <tr key={person.id}>
                      <td>
                        <Link href={`/${club.slug}/people/${person.id}`}>
                          {person.first_name} {person.last_name}
                        </Link>
                        {person.email && <small>{person.email}</small>}
                      </td>
                      <td>
                        <Pill tone={person.status === 'active' ? 'good' : 'neutral'}>
                          {personStatusLabels[person.status]}
                        </Pill>
                      </td>
                      <td>
                        {person.job_title ?? (person.work_area ? workAreaLabels[person.work_area] : '—')}
                        {person.setting && <small>{person.setting}</small>}
                      </td>
                      <td>
                        <PassportIcons items={staffPassport(person, person.checks, person.qualifications ?? [], today, (person.passport_exemptions ?? []).map((e) => e.item))} />
                      </td>
                      <td>
                        <meter className="progress" min={0} max={person.checks.length} value={done} />{' '}
                        {done}/{person.checks.length}
                        {needsAction && <small><Pill tone="bad">Action needed</Pill></small>}
                      </td>
                      <td>{formatDate(nextReview)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </HubShell>
  );
}
