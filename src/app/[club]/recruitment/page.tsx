import Link from 'next/link';
import { BellRing, Check, ChevronRight, Hourglass, Send, UserPlus } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { formatDate, outcomeLabels, stageLabels, workAreaLabels } from '@/lib/labels';
import { isCoreStep } from '@/lib/core-steps';
import type { Application, Outcome, Task, Vacancy } from '@/lib/types';
import { JOURNEY_STEPS, STUCK_DAYS, averageDays, canNudge, idleDays, isStuck, journeySteps, nextMove, type JourneyRow } from '@/lib/journey';
import { createVacancy, setVacancyOpen } from './actions';
import { nudgeApplicants } from './applicant-actions';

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

  const [applicationsResult, vacanciesResult, journeyResult] = await Promise.all([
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
    // Dates and counts for each applicant's journey (never the contents of a form or file).
    supabase.rpc('recruitment_journey', { p_org: club.id }),
  ]);
  const applications = (applicationsResult.data ?? []) as unknown as Row[];
  const vacancies = (vacanciesResult.data ?? []) as Vacancy[];

  // The journey: where everyone is, whose move it is, who has gone quiet, and how long it takes.
  const now = Date.now();
  const journeyRows = (journeyResult.data ?? []) as JourneyRow[];
  const journey = new Map(journeyRows.map((row) => [row.application_id, row]));
  const active = journeyRows.filter((row) => row.outcome === 'active');
  const onUs = active.filter((row) => nextMove(row)?.who === 'us').length;
  const onThem = active.filter((row) => nextMove(row)?.who === 'them').length;
  const stuck = active.filter((row) => isStuck(row, now));
  const toForm = averageDays(journeyRows, 'invited_at', 'form_submitted_at');
  const toCleared = averageDays(journeyRows, 'invited_at', 'cleared_at');
  const days = (value: number | null) => (value === null ? '–' : `${value} day${value === 1 ? '' : 's'}`);
  const nameOf = new Map(applications.map((app) => [app.id, app.people ? `${app.people.first_name} ${app.people.last_name}` : 'Unknown']));

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="recruitment" root>
      <PageHeading
        eyebrow="Your team"
        title="Recruitment"
        description="Follow each applicant through the safer-recruitment process to clearance."
      >
        <Link className="button accent" href={`/${club.slug}/people/new`}>
          <UserPlus size={16} aria-hidden="true" /> Invite a new starter
        </Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {outcome === 'active' && active.length > 0 && (
        <section className="jb" aria-label="New starter journey">
          <div className="jb-tiles">
            <div className="jb-tile"><span>In progress</span><strong>{active.length}</strong><small>active applicants</small></div>
            <div className={`jb-tile ${onUs ? 'is-us' : ''}`}><span>Our move</span><strong>{onUs}</strong><small>waiting on HR</small></div>
            <div className="jb-tile"><span>Their move</span><strong>{onThem}</strong><small>waiting on the applicant</small></div>
            <div className={`jb-tile ${stuck.length ? 'is-stuck' : ''}`}><span>Stuck</span><strong>{stuck.length}</strong><small>quiet for {STUCK_DAYS}+ days</small></div>
            <div className="jb-tile"><span>Invite to form sent</span><strong>{days(toForm)}</strong><small>on average</small></div>
            <div className="jb-tile"><span>Invite to cleared</span><strong>{days(toCleared)}</strong><small>on average</small></div>
          </div>
          {stuck.length > 0 && (
            <div className="jb-stuck">
              <header>
                <h2><Hourglass size={16} aria-hidden="true" /> Gone quiet</h2>
                <form action={nudgeApplicants}>
                  <input type="hidden" name="club" value={club.slug} />
                  <button className="button secondary small" type="submit"><BellRing size={14} aria-hidden="true" /> Remind everyone here</button>
                </form>
              </header>
              <ul>
                {stuck.map((row) => (
                  <li key={row.application_id}>
                    <Link href={`/${club.slug}/recruitment/${row.application_id}`}>
                      <strong>{nameOf.get(row.application_id) ?? 'Applicant'}</strong>
                      <small>{nextMove(row)?.text} · quiet for {idleDays(row, now)} days{row.last_nudged_at ? ` · reminded ${formatDate(row.last_nudged_at)}` : ''}</small>
                    </Link>
                    {canNudge(row, now) ? (
                      <form action={nudgeApplicants}>
                        <input type="hidden" name="club" value={club.slug} />
                        <input type="hidden" name="application_id" value={row.application_id} />
                        <button className="button secondary small" type="submit"><Send size={14} aria-hidden="true" /> Remind</button>
                      </form>
                    ) : <span className="jb-done">Reminded today</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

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
                const row = journey.get(app.id);
                // Their form was done outside the portal (the application step is ticked but no invitation was sent):
                // don't ask HR to send a form they already have.
                const formElsewhere = Boolean(row) && !row!.invited_at && app.application_tasks.some(
                  (t) => (t.key === 'application_received' || t.key === 'application_pack') && (t.status === 'done' || t.status === 'not_applicable'));
                const track = row ? {
                  steps: formElsewhere ? journeySteps(row).map((reached, i) => reached || i < 3) : journeySteps(row),
                  move: formElsewhere && !row.cleared_at ? { who: 'us' as const, text: 'Finish their checks and clear them to start' } : nextMove(row),
                  stuck: isStuck(row, now),
                  idle: idleDays(row, now),
                } : null;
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
                      {track ? (
                        <span className="app-progress jt">
                          <span className="jt-steps" role="img" aria-label={`${track.steps.filter(Boolean).length} of ${JOURNEY_STEPS.length} journey steps done`}>
                            {JOURNEY_STEPS.map((label, i) => (
                              <span key={label} className={track.steps[i] ? 'is-done' : ''} title={label}>{track.steps[i] && <Check size={10} aria-hidden="true" />}</span>
                            ))}
                          </span>
                          <small className={track.move ? `jt-move is-${track.move.who}${track.stuck ? ' is-stuck' : ''}` : 'jt-move'}>
                            {track.move ? `${track.move.who === 'us' ? 'Our move' : 'Their move'}: ${track.move.text}` : 'Journey complete'}
                            {track.stuck ? ` · quiet ${track.idle} days` : ''}
                          </small>
                        </span>
                      ) : (
                      <span className="app-progress">
                        <span className="app-stage">{stageLabels[app.stage]}</span>
                        <meter className="progress" min={0} max={main.length || 1} value={done} />
                        <small>{done} of {main.length} main steps</small>
                      </span>
                      )}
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
