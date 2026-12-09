import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { ArrowRight, Check, CircleCheck, Hourglass, ListChecks, Lock, Send, Trash2 } from 'lucide-react';
import { QuickButton } from '@/components/quick-button';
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
import { isCoreStep } from '@/lib/core-steps';
import { DETAILS_NEEDED, referenceFlags, referenceQuestions } from '@/lib/reference-questions';
import type { Application, RefereeRequest, Stage, Task, TaskStatus } from '@/lib/types';
import {
  addReferee,
  approveStart,
  quickTask,
  removeReferee,
  reviewReference,
  saveDeclaration,
  sendReferenceRequest,
  updateApplication,
  updateTask,
} from '../actions';
import { ApplicationFormPanel, type ApplicationFormRow } from './application-form-panel';
import { ApplicantFilesPanel } from './applicant-files-panel';
import { deleteCandidate, requestTraining } from '../applicant-actions';
import { sendStarterPolicies } from '../../people/agreement-actions';
import { SubmitButton } from '@/components/submit-button';
import { STARTER_POLICIES, findPolicy, policyState, type PolicyState } from '@/lib/starter-policies';
import type { ApplicantFile } from '@/lib/applicant-files';

export const metadata = { title: 'Application' };

const policyStateLabels: Record<PolicyState, string> = {
  missing: 'Awaiting document', ready: 'Ready to send', sent: 'Waiting for signature', signed: 'Signed',
};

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

  // Files the applicant sent from their portal. Row level security hides ID and right-to-work
  // files from recruiters.
  const { data: fileRows } = await supabase
    .from('documents')
    .select('id, kind, file_name, uploaded_at, review_status, review_note')
    .eq('org_id', club.id)
    .eq('person_id', application.people.id)
    .eq('from_applicant', true)
    .order('uploaded_at', { ascending: false });
  const applicantFiles = (fileRows ?? []) as ApplicantFile[];

  // Training portal set-up: who gets asked, and when they were last asked about this person.
  // Starter policies: what is uploaded, and what this person has been sent. HR only (row level security agrees).
  const [{ data: policyRows }, { data: sentRows }] = hr
    ? await Promise.all([
        supabase.from('document_templates').select('id, title, version')
          .eq('org_id', club.id).eq('kind', 'policy').eq('is_active', true),
        supabase.from('signature_requests').select('title, status').eq('org_id', club.id).eq('person_id', application.people.id),
      ])
    : [{ data: null }, { data: null }];
  const policyTemplates = (policyRows ?? []) as { id: string; title: string; version: number }[];
  const policySent = (sentRows ?? []) as { title: string; status: string }[];
  const policies = STARTER_POLICIES.map((name) => ({
    name,
    state: policyState(name, Boolean(findPolicy(name, policyTemplates)), policySent),
  }));
  const policiesReady = policies.filter((p) => p.state === 'ready').length;

  const [{ data: orgRow }, { data: trainingRows }] = await Promise.all([
    supabase.from('organisations').select('training_contact_name, training_contact_email').eq('id', club.id).maybeSingle(),
    supabase.from('training_requests').select('sent_at, sent_to').eq('org_id', club.id).eq('application_id', applicationId)
      .order('sent_at', { ascending: false }).limit(1),
  ]);
  const trainingContact = (orgRow?.training_contact_email as string | null)
    ? { name: ((orgRow?.training_contact_name as string | null) ?? 'the training contact'), email: orgRow?.training_contact_email as string }
    : null;
  const trainingAsked = ((trainingRows ?? []) as { sent_at: string; sent_to: string }[])[0] ?? null;

  const cookieStore = await cookies();
  const freshLinks = referees
    .map((r) => ({ referee: r, link: cookieStore.get(`reference-link-${r.id}`)?.value }))
    .filter((x): x is { referee: RefereeRequest; link: string } => Boolean(x.link));

  // Main steps are shown by stage; the rest are kept under "Optional steps".
  const coreTasks = tasks.filter(isCoreStep);
  const optionalTasks = tasks.filter((t) => !isCoreStep(t));
  const stages = [...new Set(coreTasks.map((t) => t.stage))] as Stage[];
  const isDone = (t: Task) => t.status === 'done' || t.status === 'not_applicable';
  const stageInfo = stages.map((stage) => {
    const items = coreTasks.filter((t) => t.stage === stage);
    const done = items.filter(isDone).length;
    return { stage, items, done, total: items.length, complete: done === items.length };
  });
  const current = stageInfo.find((s) => !s.complete)?.stage ?? null;
  const stepsDone = coreTasks.filter(isDone).length;
  const optionalDone = optionalTasks.filter(isDone).length;
  const verifiedRefs = referees.filter((r) => r.status === 'verified').length;
  const cleared = Boolean(application.start_approved_at);
  const person = application.people;

  // Everything still outstanding, in one list: what we need to do, and what we are waiting for.
  type Todo = { who: 'us' | 'them'; text: string; href: string };
  const todos: Todo[] = [];
  if (!cleared) {
    const fs = applicationForm?.status;
    if (!applicationForm) todos.push({ who: 'us', text: 'Send the application form', href: '#form' });
    else if (fs === 'draft') todos.push({ who: 'them', text: `${person.first_name} to finish the application form`, href: '#form' });
    else if (fs === 'changes_requested') todos.push({ who: 'them', text: `${person.first_name} to update the application form`, href: '#form' });
    else if (fs === 'submitted') todos.push({ who: 'us', text: 'Read and accept the application form', href: '#form' });

    const filesWaiting = applicantFiles.filter((f) => f.review_status === 'waiting').length;
    if (filesWaiting > 0) todos.push({ who: 'us', text: `Check ${filesWaiting} file${filesWaiting === 1 ? '' : 's'} ${person.first_name} sent`, href: '#files' });
    const sentBack = applicantFiles.filter((f) => f.review_status === 'returned' && !applicantFiles.some((g) => g.kind === f.kind && g.review_status !== 'returned')).length;
    if (sentBack > 0) todos.push({ who: 'them', text: `${person.first_name} to send a clearer copy of ${sentBack} file${sentBack === 1 ? '' : 's'}`, href: '#files' });

    for (const ref of referees) {
      if (ref.status === 'draft') todos.push({ who: 'us', text: `Send the reference request to ${ref.referee_name}`, href: '#references' });
      else if (ref.status === 'sent') todos.push({ who: 'them', text: `${ref.referee_name} to return their reference`, href: '#references' });
      else if (ref.status === 'received') todos.push({ who: 'us', text: `Review the reference from ${ref.referee_name}${hr ? '' : ' (HR)'}`, href: '#references' });
    }
    const refsShort = club.required_references - referees.length;
    if (refsShort > 0) todos.push({ who: 'us', text: `Add ${refsShort} more referee${refsShort === 1 ? '' : 's'}`, href: '#references' });

    for (const task of coreTasks.filter((t) => t.stage === current && !isDone(t))) {
      todos.push({ who: 'us', text: task.title, href: `#stage-${task.stage}` });
    }
    if (blockers.length > 0) todos.push({ who: 'us', text: `Complete ${blockers.length} start ${blockers.length === 1 ? 'requirement' : 'requirements'}: ${blockers.map((b) => b.replace(/^(Check|Training): /, '').replace(/ completed in the last 12 months| in date/, '')).join(', ')}`, href: '#clearance' });
    if (blockers.length === 0) todos.push({ who: 'us', text: 'Approve their start', href: '#clearance' });
  }
  const ours = todos.filter((t) => t.who === 'us');
  const theirs = todos.filter((t) => t.who === 'them');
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
        {role === 'owner' && (
          <details className="hd-delete">
            <summary className="button secondary"><Trash2 size={15} aria-hidden="true" /> Delete</summary>
            <form className="hd-delete-body" action={deleteCandidate}>
              {hidden}
              <input type="hidden" name="person_id" value={application.people.id} />
              <strong>Delete {person.first_name} {person.last_name}?</strong>
              <p className="small muted">
                Removes their application, form, checks, references, signed documents and uploaded files for good.
                Anyone who has started work cannot be deleted here.
              </p>
              <label className="checkbox">
                <input type="checkbox" name="confirm" required /><span>I understand this cannot be undone</span>
              </label>
              <SubmitButton className="button danger small" pendingText="Deleting…">Delete candidate</SubmitButton>
            </form>
          </details>
        )}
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

      <div className="summary-tiles">
        <div className={`summary-tile ${stepsDone === coreTasks.length ? 'is-good' : ''}`}>
          <span>Main steps</span>
          <strong>{stepsDone} of {coreTasks.length}</strong>
          <meter className="progress" min={0} max={coreTasks.length || 1} value={stepsDone} />
        </div>
        <div className={`summary-tile ${verifiedRefs >= club.required_references ? 'is-good' : ''}`}>
          <span>References verified</span>
          <strong>{verifiedRefs} of {club.required_references}</strong>
          <a className="small" href="#references">View references</a>
        </div>
        <div className={`summary-tile ${cleared ? 'is-good' : blockers.length > 0 ? 'is-warn' : 'is-ready'}`}>
          <span>Clearance to start</span>
          <strong>{cleared ? 'Cleared' : blockers.length > 0 ? `${blockers.length} to do` : 'Ready to approve'}</strong>
          <a className="small" href="#clearance">{cleared ? `On ${formatDate(application.start_approved_at)}` : 'See what’s left'}</a>
        </div>
      </div>

      {todos.length > 0 && (
        <section className={theirs.length ? 'todo' : 'todo is-solo'} aria-label="What’s left to do">
          <div className="todo-col is-us">
            <h2><ListChecks size={17} aria-hidden="true" /> Our move <span>{ours.length}</span></h2>
            {ours.length ? (
              <ol>
                {ours.map((t, i) => (
                  <li key={i}><a href={t.href}><span className="todo-n">{i + 1}</span>{t.text}<ArrowRight size={14} aria-hidden="true" /></a></li>
                ))}
              </ol>
            ) : <p>Nothing for us to do right now.</p>}
          </div>
          {theirs.length > 0 && (
            <div className="todo-col is-them">
              <h2><Hourglass size={16} aria-hidden="true" /> Waiting on others <span>{theirs.length}</span></h2>
              <ul>
                {theirs.map((t, i) => <li key={i}><a href={t.href}>{t.text}</a></li>)}
              </ul>
            </div>
          )}
        </section>
      )}

      <nav className="stepper" aria-label="Recruitment stages">
        {stageInfo.map((s, i) => (
          <a
            key={s.stage}
            href={`#stage-${s.stage}`}
            className={`stepper-step ${s.complete ? 'is-done' : s.stage === current ? 'is-current' : ''}`}
            aria-current={s.stage === current ? 'step' : undefined}
          >
            <span className="stepper-dot">{s.complete ? <Check size={12} aria-hidden="true" /> : i + 1}</span>
            <span className="stepper-label">{stageLabels[s.stage]}</span>
            <span className="stepper-count">{s.done}/{s.total}</span>
          </a>
        ))}
      </nav>

      <div className="grid-sidebar">
        <div>
          <Panel title="Recruitment steps" description="The main steps, with the current stage open. Starting needs ID, right to work and DBS verified, plus KCSIE and allergies training in date.">
            {stageInfo.map((s) => (
              <details
                className={`stage ${s.complete ? 'is-done' : s.stage === current ? 'is-current' : ''}`}
                id={`stage-${s.stage}`}
                key={s.stage}
                open={s.stage === current}
              >
                <summary>
                  <span className="stage-name">{stageLabels[s.stage]}</span>
                  <span className="stage-count">{s.complete ? 'All done' : `${s.done} of ${s.total} done`}</span>
                </summary>
                <ul className="steps">
                  {s.items.map((task) => (
                    <TaskRow key={task.id} task={task} hr={hr} hidden={hidden} />
                  ))}
                </ul>
              </details>
            ))}
            {optionalTasks.length > 0 && (
              <details className="stage is-optional" id="optional-steps">
                <summary>
                  <span className="stage-name">Optional steps</span>
                  <span className="stage-count">{optionalDone} of {optionalTasks.length} done</span>
                </summary>
                <p className="small muted stage-note">Use these if they help. They don’t hold anything up.</p>
                <ul className="steps">
                  {optionalTasks.map((task) => (
                    <TaskRow key={task.id} task={task} hr={hr} hidden={hidden} stage={stageLabels[task.stage]} />
                  ))}
                </ul>
              </details>
            )}
          </Panel>

          <div id="references" />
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
                  <>
                    {referenceFlags(ref.response).length > 0 && (
                      <div className="ref-flags">
                        {referenceFlags(ref.response).map((flag) => <Pill key={flag} tone="bad">{flag}</Pill>)}
                      </div>
                    )}
                    {referenceQuestions.some((q) => q.kind === 'rating' && ref.response?.[q.key]) && (
                      <dl className="ref-ratings">
                        {referenceQuestions.filter((q) => q.kind === 'rating' && ref.response?.[q.key]).map((q) => (
                          <div key={q.key}>
                            <dt>{q.label}</dt>
                            <dd className={`is-${(ref.response?.[q.key] ?? '').toLowerCase().replace(/[^a-z]/g, '')}`}>{ref.response?.[q.key]}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    <dl className="reference-response">
                      {referenceQuestions.filter((q) => q.kind !== 'rating').map((q) =>
                        ref.response?.[q.key] ? (
                          <div key={q.key}>
                            <dt>{q.label}</dt>
                            <dd className={(q.key in DETAILS_NEEDED && ref.response[q.key] === 'yes') || (q.key === 'would_reemploy' && ref.response[q.key] === 'no') ? 'is-flag' : undefined}>
                              {q.kind === 'yesno' ? (ref.response[q.key] === 'yes' ? 'Yes' : 'No') : ref.response[q.key]}
                            </dd>
                          </div>
                        ) : null,
                      )}
                    </dl>
                  </>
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

          <div id="form" />
          <ApplicationFormPanel hidden={hidden} form={applicationForm} applicantEmail={person.email} />
        </div>

        <div>
          <div id="clearance" />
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
                      <p className="muted small">Needed before this person can start (ID, right to work, DBS, KCSIE in the last 12 months, allergies and anaphylaxis):</p>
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

          {applicationForm && (
            <ApplicantFilesPanel
              hidden={hidden}
              files={applicantFiles}
              firstName={person.first_name}
              openHref={(id) => `/${club.slug}/people/${person.id}/documents/${id}`}
              hr={hr}
            />
          )}

          {hr && (
            <Panel
              title="Policies to sign"
              description={`${policies.filter((p) => p.state === 'signed').length} of ${policies.length} signed`}
            >
              <ul className="pol-list">
                {policies.map((p) => (
                  <li key={p.name} className={`is-${p.state}`}>
                    <span>{p.name}</span>
                    {p.state === 'missing' ? (
                      <Link href={`/${club.slug}/documents?tab=upload`}>Awaiting document</Link>
                    ) : (
                      <em>{policyStateLabels[p.state]}</em>
                    )}
                  </li>
                ))}
              </ul>
              {policiesReady > 0 && (
                <form className="panel-body" action={sendStarterPolicies}>
                  {hidden}
                  <input type="hidden" name="person_id" value={application.people.id} />
                  <SubmitButton className="button accent small" pendingText="Sending…">
                    <Send size={14} aria-hidden="true" /> Send {policiesReady} for signature
                  </SubmitButton>
                </form>
              )}
            </Panel>
          )}

          <Panel title="Training set-up (SSCPD)" description="KCSIE and Allergies and Anaphylaxis, needed before they can start.">
            <div className="panel-body">
              {trainingAsked ? (
                <p className="flash notice">
                  <CircleCheck size={18} aria-hidden="true" /> {trainingContact?.name ?? trainingAsked.sent_to} was emailed on {formatDate(trainingAsked.sent_at)}.
                </p>
              ) : (
                <p className="small muted">
                  {trainingContact
                    ? `${trainingContact.name} is emailed automatically when you accept the application form.`
                    : 'No training contact is set yet. The owner can add one under Settings → Team & access → Training contact.'}
                </p>
              )}
              {trainingContact && (
                <form className="spaced-top" action={requestTraining}>
                  {hidden}
                  <button className="button secondary small" type="submit">
                    <Send size={14} aria-hidden="true" /> {trainingAsked ? 'Send again' : `Email ${trainingContact.name.split(' ')[0]} now`}
                  </button>
                </form>
              )}
            </div>
          </Panel>

          <Panel title="Stage and outcome">
            <form className="form panel-body" action={updateApplication}>
              {hidden}
              <div className="stage-row">
                <Field label="Stage">
                  <select name="stage" defaultValue={application.stage}>
                    {Object.entries(stageLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
                <Field label="Outcome">
                  <select name="outcome" defaultValue={application.outcome}>
                    {Object.entries(outcomeLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
                <button className="button secondary small" type="submit">Save</button>
              </div>
              <p className="small muted">“Hired” is set automatically when a start is approved.</p>
            </form>
          </Panel>

          {hr && (
            <Panel
              title="Safeguarding declaration"
              description={declaration ? `Recorded · declared ${formatDate(declaration.declared_on)}` : 'HR only. Not recorded yet.'}
            >
              <details className="inline-edit panel-body">
              <summary>{declaration ? 'View or update' : 'Record the declaration'}</summary>
              <form className="form" action={saveDeclaration}>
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
              </details>
            </Panel>
          )}
        </div>
      </div>
    </HubShell>
  );
}

function TaskRow({ task, hr, hidden, stage }: { task: Task; hr: boolean; hidden: React.ReactNode; stage?: string }) {
  const hrOnly = task.queue === 'vetting' || task.queue === 'safeguarding';
  const canEdit = hr || !hrOnly;
  const done = task.status === 'done' || task.status === 'not_applicable';
  const state = done
    ? task.decision && task.result !== 'pass' && task.status === 'done' ? 'is-bad' : 'is-done'
    : task.status === 'in_progress' ? 'is-progress' : '';
  const statuses: TaskStatus[] = task.waivable
    ? ['todo', 'in_progress', 'done', 'not_applicable']
    : ['todo', 'in_progress', 'done'];
  const quick = (status: 'todo' | 'done', result?: 'pass' | 'hold' | 'decline') => (
    <form action={quickTask}>
      {hidden}
      <input type="hidden" name="task_id" value={task.id} />
      <input type="hidden" name="status" value={status} />
      {result && <input type="hidden" name="result" value={result} />}
      <QuickButton to={status === 'done' && result !== 'hold' && result !== 'decline' ? 'done' : 'todo'} className={`button small ${status === 'todo' ? 'secondary' : result === 'decline' ? 'danger' : result === 'hold' ? 'secondary' : 'accent'}`}>
        {status === 'todo' ? 'Reopen' : result ? taskResultLabels[result] : 'Done'}
      </QuickButton>
    </form>
  );

  return (
    <li className={`step ${state}`}>
      <span className="step-dot" aria-hidden="true">{done ? <Check size={12} /> : null}</span>
      <div className="step-body">
        <div className="step-title">{task.title}</div>
        <div className="task-meta">
          {stage && <span>{stage}</span>}
          <span>{queueLabels[task.queue] ?? task.queue}</span>
          {task.status === 'in_progress' && <span>In progress</span>}
          {task.status === 'not_applicable' && <span>Not applicable</span>}
          {task.decision && task.result !== 'pending' && <span>{taskResultLabels[task.result]}</span>}
          {task.due_on && !done && <span>Due {formatDate(task.due_on)}</span>}
          {task.completed_at && <span>Done {formatDate(task.completed_at)}</span>}
          {hrOnly && !hr && <span><Lock size={11} aria-hidden="true" /> HR completes this</span>}
        </div>
        {task.note && <p className="small muted">{task.note}</p>}
      </div>
      {canEdit && (
        <div className="step-actions">
          {done
            ? quick('todo')
            : task.decision
              ? <>{quick('done', 'pass')}{quick('done', 'hold')}{quick('done', 'decline')}</>
              : quick('done')}
        </div>
      )}
      {canEdit && (
          <details className="step-more">
          <summary aria-label={`More options for ${task.title}`}>More options</summary>
          <form className="form" action={updateTask}>
            {hidden}
            <input type="hidden" name="task_id" value={task.id} />
            <div className="form-row">
              <Field label="Status">
                <select name="status" defaultValue={task.status}>
                  {statuses.map((st) => <option key={st} value={st}>{taskStatusLabels[st]}</option>)}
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
      )}
    </li>
  );
}
