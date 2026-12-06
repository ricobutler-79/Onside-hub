import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { formatDate, outcomeLabels, stageLabels, workAreaLabels } from '@/lib/labels';
import { isCoreStep } from '@/lib/core-steps';
import type { Application, Outcome, Task, Vacancy } from '@/lib/types';
import { createVacancy, setVacancyOpen } from './actions';

export const metadata = { title: 'Recruitment' };

type Row = Application & {
  people: { first_name: string; last_name: string } | null;
  vacancies: { title: string } | null;
  application_tasks: Pick<Task, 'status' | 'key'>[];
};

const OUTCOME_FILTERS: Outcome[] = ['active', 'on_hold', 'hired', 'rejected', 'withdrawn'];

export default async function RecruitmentPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, ADMIN_ROLES);

  const requested = param(query.outcome) as Outcome | undefined;
  const outcome: Outcome = requested && OUTCOME_FILTERS.includes(requested) ? requested : 'active';

  const [applicationsResult, vacanciesResult] = await Promise.all([
    supabase
      .from('applications')
      .select(
        'id, person_id, vacancy_id, stage, outcome, start_approved_at, approval_revoked_reason, created_at, people ( first_name, last_name ), vacancies ( title ), application_tasks ( status, key )',
      )
      .eq('org_id', club.id)
      .eq('outcome', outcome)
      .order('created_at', { ascending: false })
      .limit(300),
    supabase.from('vacancies').select('*').eq('org_id', club.id).order('is_open', { ascending: false }).order('title'),
  ]);
  const applications = (applicationsResult.data ?? []) as unknown as Row[];
  const vacancies = (vacanciesResult.data ?? []) as Vacancy[];

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="recruitment">
      <PageHeading
        eyebrow="Your team"
        title="Recruitment"
        description="Follow each applicant through the safer-recruitment process to clearance."
      />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="grid-sidebar">
        <section className="panel">
          <div className="filter-bar">
            <nav className="chips" aria-label="Filter applications">
              {OUTCOME_FILTERS.map((value) => (
                <Link key={value} className="chip" href={`?outcome=${value}`} aria-current={value === outcome ? 'true' : undefined}>
                  {outcomeLabels[value]}
                </Link>
              ))}
            </nav>
          </div>
          <p className="list-count">
            {applications.length} {applications.length === 1 ? 'application' : 'applications'} · start one from a person’s record
          </p>
          {applications.length === 0 ? (
            <p className="empty">No applications here.</p>
          ) : (
            <ul className="person-list">
              {applications.map((app) => {
                const main = app.application_tasks.filter(isCoreStep);
                const done = main.filter((t) => t.status === 'done' || t.status === 'not_applicable').length;
                const cleared = Boolean(app.start_approved_at);
                return (
                  <li key={app.id}>
                    <Link className={`person-row app-row ${cleared ? 'is-good' : app.approval_revoked_reason ? 'is-bad' : ''}`} href={`/${club.slug}/recruitment/${app.id}`}>
                      <span className="avatar" aria-hidden="true">
                        {app.people ? `${app.people.first_name.charAt(0)}${app.people.last_name.charAt(0)}` : '?'}
                      </span>
                      <span className="person-main">
                        <strong>{app.people ? `${app.people.first_name} ${app.people.last_name}` : 'Unknown'}</strong>
                        <small>{app.vacancies?.title ?? 'General application'} · started {formatDate(app.created_at)}</small>
                      </span>
                      <span className="app-progress">
                        <span className="app-stage">{stageLabels[app.stage]}</span>
                        <meter className="progress" min={0} max={main.length || 1} value={done} />
                        <small>{done} of {main.length} main steps</small>
                      </span>
                      <span className="person-state">
                        {cleared ? 'Cleared to start' : app.approval_revoked_reason ? 'Clearance withdrawn' : 'Not cleared yet'}
                      </span>
                      <ChevronRight className="person-arrow" size={18} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

      <Panel title="Vacancies">
        {vacancies.length > 0 && (
          <table className="table">
            <tbody>
              {vacancies.map((v) => (
                <tr key={v.id}>
                  <td>
                    {v.title}
                    <small>{[workAreaLabels[v.work_area], v.setting].filter(Boolean).join(' · ')}</small>
                  </td>
                  <td>
                    <Pill tone={v.is_open ? 'good' : 'neutral'}>{v.is_open ? 'Open' : 'Closed'}</Pill>
                  </td>
                  <td>
                    <form action={setVacancyOpen}>
                      <input type="hidden" name="club" value={club.slug} />
                      <input type="hidden" name="vacancy_id" value={v.id} />
                      <input type="hidden" name="is_open" value={v.is_open ? 'false' : 'true'} />
                      <button className="button secondary small" type="submit">
                        {v.is_open ? 'Close' : 'Reopen'}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details className="inline-edit panel-body" open={vacancies.length === 0}>
        <summary>Add a vacancy</summary>
        <form className="form" action={createVacancy}>
          <input type="hidden" name="club" value={club.slug} />
          <div className="form-row">
            <Field label="Job title">
              <input name="title" maxLength={120} required />
            </Field>
            <Field label="Work area">
              <select name="work_area" required defaultValue="">
                <option value="" disabled>Choose…</option>
                {Object.entries(workAreaLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Setting" hint="Optional: the school or club">
            <input name="setting" maxLength={80} />
          </Field>
          <div className="button-row">
            <button className="button accent small" type="submit">Add vacancy</button>
          </div>
        </form>
        </details>
      </Panel>
      </div>
    </HubShell>
  );
}
