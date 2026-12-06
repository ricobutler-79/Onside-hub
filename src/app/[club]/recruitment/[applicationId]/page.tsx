import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { CircleCheck, Lock, Send } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, isHr, requireMember } from '@/lib/auth';
import {
  formatDate,
  outcomeLabels,
  queueLabels,
  referenceStatusLabels,
  referenceTone,
  stageLabels,
  taskResultLabels,
  taskStatusLabels,
} from '@/lib/labels';
import { referenceQuestions } from '@/lib/reference-questions';
import type { Application, RefereeRequest, Stage, Task, TaskStatus } from '@/lib/types';
import {
  addReferee,
  approveStart,
  removeReferee,
  reviewReference,
  saveDeclaration,
  sendReferenceRequest,
  updateApplication,
  updateTask,
} from '../actions';
import { ApplicationFormPanel, type ApplicationFormRow } from './application-form-panel';

export const metadata = { title: 'Application' };

type Params = { club: string; applicationId: string };
type ApplicationRow = Application & {
  people: { id: string; first_name: string; last_name: string; email: string | null };
  vacancies: { title: string } | null;
};
type Declaration = { has_disclosure: boolean; details: string | null; declared_on: string };

export default async function ApplicationPage({ params, searchParams }: PageProps<Params>) {
  const { club: slug, applicationId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, ADMIN_ROLES);
  const hr = isHr(role);

  const [appResult, tasksResult, refsResult, blockersResult, declarationResult, formResult] = await Promise.all([
    supabase
      .from('applications')
      .select('*, people ( id, first_name, last_name, email ), vacancies ( title )')
      .eq('org_id', club.id)
      .eq('id', applicationId)
      .maybeSingle(),
    supabase.from('application_tasks').select('*').eq('application_id', applicationId).order('position'),
    supabase.from('referee_requests').select('*').eq('application_id', applicationId).order('created_at'),
    supabase.rpc('start_blockers', { p_application: applicationId }),
    // Returns nothing for recruiters: row level security keeps declarations HR-only.
    supabase.from('safeguarding_declarations').select('*').eq('application_id', applicationId).maybeSingle(),
    supabase
      .from('application_forms')
      .select('id, status, data, submitted_at, review_note, updated_at')
      .eq('application_id', applicationId)
      .maybeSingle(),
  ]);

  const application = appResult.data as ApplicationRow | null;
  if (!application) notFound();
  const tasks = (tasksResult.data ?? []) as Task[];
  const referees = (refsResult.data ?? []) as RefereeRequest[];
  const blockers = (blockersResult.data ?? []) as string[];
  const declaration = declarationResult.data as Declaration | null;
  const applicationForm = formResult.data as ApplicationFormRow | null;

  const cookieStore = await cookies();
  const freshLinks = referees
    .map((r) => ({ referee: r, link: cookieStore.get(`reference-link-${r.id}`)?.value }))
    .filter((x): x is { referee: RefereeRequest; link: string } => Boolean(x.link));

  const stages = [...new Set(tasks.map((t) => t.stage))] as Stage[];
  const person = application.people;
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="application_id" value={application.id} />
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="recruitment">
      <BackLink href={`/${club.slug}/recruitment`}>All applications</BackLink>
      <PageHeading
        eyebrow={stageLabels[application.stage]}
        title={`${person.first_name} ${person.last_name}`}
        description={`${application.vacancies?.title ?? 'General application'} · ${outcomeLabels[application.outcome]}`}
      >
        <Link className="button secondary" href={`/${club.slug}/people/${person.id}`}>
          Checks & documents
        </Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {freshLinks.map(({ referee, link }) => (
        <div className="callout spaced" key={referee.id}>
          <p>
            <strong>Link for {referee.referee_name}</strong> — copy it now and send it to {referee.referee_email}.
            It won’t be shown again. It works once and expires in 21 days.
          </p>
          <code className="token-box">{link}</code>
        </div>
      ))}

      <div className="grid-sidebar">
        <div>
          <ApplicationFormPanel hidden={hidden} form={applicationForm} applicantEmail={person.email} />
          <Panel title="Recruitment steps" description="Steps marked required must be done before someone can start.">
            {stages.map((stage) => (
              <div className="stage-group" key={stage}>
                <h3>{stageLabels[stage]}</h3>
                {tasks
                  .filter((t) => t.stage === stage)
                  .map((task) => (
                    <TaskRow key={task.id} task={task} hr={hr} hidden={hidden} />
                  ))}
              </div>
            ))}
          </Panel>

          <Panel
            title="References"
            description={`${club.required_references} verified reference${club.required_references === 1 ? '' : 's'} required.`}
          >
            {referees.map((ref) => (
              <div className="reference" key={ref.id}>
                <div className="button-row">
                  <strong>{ref.referee_name}</strong>
                  <Pill tone={referenceTone(ref.status)}>{referenceStatusLabels[ref.status]}</Pill>
                </div>
                <span className="muted small">
                  {[ref.referee_email, ref.referee_org, ref.relationship].filter(Boolean).join(' · ')}
                  {ref.sent_at && ` · sent ${formatDate(ref.sent_at)}`}
                  {ref.received_at && ` · received ${formatDate(ref.received_at)}`}
                </span>

                {(ref.status === 'draft' || ref.status === 'sent') && (
                  <div className="button-row">
                    <form action={sendReferenceRequest}>
                      {hidden}
                      <input type="hidden" name="reference_id" value={ref.id} />
                      <button className="button secondary small" type="submit">
                        <Send size={14} aria-hidden="true" />
                        {ref.status === 'draft' ? 'Send request' : 'Send a new link'}
                      </button>
                    </form>
                    {ref.status === 'draft' && (
                      <form action={removeReferee}>
                        {hidden}
                        <input type="hidden" name="reference_id" value={ref.id} />
                        <button className="button secondary small" type="submit">Remove</button>
                      </form>
                    )}
                  </div>
                )}

                {ref.response && (
                  <dl className="reference-response">
                    {referenceQuestions.map((q) =>
                      ref.response?.[q.key] ? (
                        <div key={q.key}>
                          <dt>{q.label}</dt>
                          <dd>{ref.response[q.key]}</dd>
                        </div>
                      ) : null,
                    )}
                  </dl>
                )}

                {ref.status === 'received' && hr && (
                  <form className="form" action={reviewReference}>
                    {hidden}
                    <input type="hidden" name="reference_id" value={ref.id} />
                    <Field label="Review notes" hint="How you confirmed the referee is genuine, and any follow-up.">
                      <textarea name="review_notes" required minLength={5} maxLength={4000} />
                    </Field>
                    <div className="button-row">
                      <button className="button accent small" name="status" value="verified" type="submit">
                        Verify reference
                      </button>
                      <button className="button danger small" name="status" value="concern" type="submit">
                        Raise a concern
                      </button>
                    </div>
                  </form>
                )}
                {ref.review_notes && <p className="small muted">Review: {ref.review_notes}</p>}
              </div>
            ))}
            <details className="inline-edit panel-body">
              <summary>Add a referee</summary>
              <form className="form" action={addReferee}>
                {hidden}
                <div className="form-row">
                  <Field label="Name"><input name="referee_name" maxLength={120} required /></Field>
                  <Field label="Email"><input name="referee_email" type="email" maxLength={254} required /></Field>
                </div>
                <div className="form-row">
                  <Field label="Organisation"><input name="referee_org" maxLength={120} /></Field>
                  <Field label="Relationship" hint="e.g. Line manager"><input name="relationship" maxLength={120} /></Field>
                </div>
                <button className="button accent small" type="submit">Add referee</button>
              </form>
            </details>
          </Panel>
        </div>

        <div>
          <Panel title="Clearance to start">
            <div className="panel-body">
              {application.start_approved_at ? (
                <p className="flash notice">
                  <CircleCheck size={18} aria-hidden="true" /> Cleared to start on {formatDate(application.start_approved_at)}.
                </p>
              ) : (
                <>
                  {application.approval_revoked_reason && (
                    <p className="callout warn">Clearance was withdrawn: {application.approval_revoked_reason}</p>
                  )}
                  {blockers.length > 0 ? (
                    <>
                      <p className="muted small">Still to do before this person can start:</p>
                      <ul className="blockers small">
                        {blockers.map((b) => <li key={b}>{b}</li>)}
                      </ul>
                    </>
                  ) : (
                    <p className="callout">Everything required is complete.</p>
                  )}
                  {hr ? (
                    <form className="spaced-top" action={approveStart}>
                      {hidden}
                      <button className="button accent" type="submit" disabled={blockers.length > 0}>
                        Approve start
                      </button>
                    </form>
                  ) : (
                    <p className="small muted spaced-top">
                      <Lock size={12} aria-hidden="true" /> An HR manager or owner approves starts.
                    </p>
                  )}
                </>
              )}
            </div>
          </Panel>

          <Panel title="Application">
            <form className="form panel-body" action={updateApplication}>
              {hidden}
              <Field label="Stage">
                <select name="stage" defaultValue={application.stage}>
                  {Object.entries(stageLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="Outcome" hint="“Hired” is set automatically when a start is approved.">
                <select name="outcome" defaultValue={application.outcome}>
                  {Object.entries(outcomeLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <button className="button secondary small" type="submit">Save</button>
            </form>
          </Panel>

          {hr && (
            <Panel title="Safeguarding declaration" description="HR only. Keep details factual and brief.">
              <form className="form panel-body" action={saveDeclaration}>
                {hidden}
                <Field label="Date declared">
                  <input name="declared_on" type="date" defaultValue={declaration?.declared_on ?? ''} required />
                </Field>
                <Field label="Anything declared?">
                  <select name="has_disclosure" defaultValue={declaration?.has_disclosure ? 'yes' : 'no'}>
                    <option value="no">Nothing declared</option>
                    <option value="yes">Something declared</option>
                  </select>
                </Field>
                <Field label="Details or where the record is kept">
                  <textarea name="details" defaultValue={declaration?.details ?? ''} maxLength={8000} />
                </Field>
                <button className="button accent small" type="submit">
                  {declaration ? 'Update declaration' : 'Save declaration'}
                </button>
              </form>
            </Panel>
          )}
        </div>
      </div>
    </HubShell>
  );
}

function TaskRow({ task, hr, hidden }: { task: Task; hr: boolean; hidden: React.ReactNode }) {
  const hrOnly = task.queue === 'vetting' || task.queue === 'safeguarding';
  const canEdit = hr || !hrOnly;
  const statuses: TaskStatus[] = task.waivable
    ? ['todo', 'in_progress', 'done', 'not_applicable']
    : ['todo', 'in_progress', 'done'];
  const tone = task.status === 'done' || task.status === 'not_applicable' ? 'good' : task.status === 'in_progress' ? 'info' : 'neutral';

  return (
    <div className="task">
      <div>
        <div className="task-title">{task.title}</div>
        <div className="task-meta">
          <span>{queueLabels[task.queue] ?? task.queue}</span>
          {task.required_before_start && <span>· Required before start</span>}
          {task.due_on && <span>· Due {formatDate(task.due_on)}</span>}
          {task.completed_at && <span>· Done {formatDate(task.completed_at)}</span>}
        </div>
        {task.note && <p className="small muted">{task.note}</p>}
      </div>
      <div className="button-row">
        {task.decision && task.result !== 'pending' && (
          <Pill tone={task.result === 'pass' ? 'good' : 'bad'}>{taskResultLabels[task.result]}</Pill>
        )}
        <Pill tone={tone}>{taskStatusLabels[task.status]}</Pill>
      </div>
      {canEdit ? (
        <details className="inline-edit">
          <summary>Update</summary>
          <form className="form" action={updateTask}>
            {hidden}
            <input type="hidden" name="task_id" value={task.id} />
            <div className="form-row">
              <Field label="Status">
                <select name="status" defaultValue={task.status}>
                  {statuses.map((s) => <option key={s} value={s}>{taskStatusLabels[s]}</option>)}
                </select>
              </Field>
              {task.decision ? (
                <Field label="Decision">
                  <select name="result" defaultValue={task.result}>
                    {Object.entries(taskResultLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
              ) : (
                <Field label="Due">
                  <input name="due_on" type="date" defaultValue={task.due_on ?? ''} />
                </Field>
              )}
            </div>
            <Field label="Note">
              <textarea name="note" defaultValue={task.note ?? ''} maxLength={4000} />
            </Field>
            <button className="button accent small" type="submit">Save step</button>
          </form>
        </details>
      ) : (
        <p className="small muted"><Lock size={12} aria-hidden="true" /> HR completes this step.</p>
      )}
    </div>
  );
}
