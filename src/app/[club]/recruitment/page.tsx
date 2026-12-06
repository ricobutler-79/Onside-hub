import Link from 'next/link';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { formatDate, outcomeLabels, stageLabels, workAreaLabels } from '@/lib/labels';
import type { Application, Outcome, Task, Vacancy } from '@/lib/types';
import { createVacancy, setVacancyOpen } from './actions';

export const metadata = { title: 'Recruitment' };

type Row = Application & {
  people: { first_name: string; last_name: string } | null;
  vacancies: { title: string } | null;
  application_tasks: Pick<Task, 'status' | 'required_before_start'>[];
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
        'id, person_id, vacancy_id, stage, outcome, start_approved_at, approval_revoked_reason, created_at, people ( first_name, last_name ), vacancies ( title ), application_tasks ( status, required_before_start )',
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
        eyebrow="Recruitment & People"
        title="Recruitment"
        description="Follow each applicant through the safer-recruitment process to clearance."
      />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel
        title="Applications"
        description="Start an application from a person’s record."
        actions={
          <nav className="button-row" aria-label="Filter applications">
            {OUTCOME_FILTERS.map((value) => (
              <Link
                key={value}
                className={`button small ${value === outcome ? 'accent' : 'secondary'}`}
                href={`?outcome=${value}`}
                aria-current={value === outcome ? 'page' : undefined}
              >
                {outcomeLabels[value]}
              </Link>
            ))}
          </nav>
        }
      >
        {applications.length === 0 ? (
          <p className="empty">No applications here.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Applicant</th>
                  <th>Stage</th>
                  <th>Required steps done</th>
                  <th>Started</th>
                  <th>Clearance</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((app) => {
                  const required = app.application_tasks.filter((t) => t.required_before_start);
                  const done = required.filter((t) => t.status === 'done' || t.status === 'not_applicable').length;
                  return (
                    <tr key={app.id}>
                      <td>
                        <Link href={`/${club.slug}/recruitment/${app.id}`}>
                          {app.people ? `${app.people.first_name} ${app.people.last_name}` : 'Unknown'}
                        </Link>
                        <small>{app.vacancies?.title ?? 'General application'}</small>
                      </td>
                      <td>{stageLabels[app.stage]}</td>
                      <td>
                        <meter className="progress" min={0} max={required.length} value={done} /> {done}/{required.length}
                      </td>
                      <td>{formatDate(app.created_at)}</td>
                      <td>
                        {app.start_approved_at ? (
                          <Pill tone="good">Cleared {formatDate(app.start_approved_at)}</Pill>
                        ) : app.approval_revoked_reason ? (
                          <Pill tone="bad">Clearance withdrawn</Pill>
                        ) : (
                          <Pill>Not yet</Pill>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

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
        <form className="form panel-body" action={createVacancy}>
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
      </Panel>
    </HubShell>
  );
}
