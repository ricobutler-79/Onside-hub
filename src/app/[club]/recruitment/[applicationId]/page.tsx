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
  formatDateTime,
  outcomeLabels,
  referenceStatusLabels,
  referenceTone,
  taskResultLabels,
} from '@/lib/labels';
import { VETTING_CHECKS, hireStages } from '@/lib/hire-stages';
import { isOpenScreening } from '@/lib/zinc-labels';
import { DETAILS_NEEDED, referenceFlags, referenceQuestions } from '@/lib/reference-questions';
import type { Application, RefereeRequest, Task } from '@/lib/types';
import {
  addReferee,
  approveStart,
  quickTask,
  recordInterview,
  removeReferee,
  reviewReference,
  sendReferenceRequest,
  updateApplication,
  verifyStartCheck,
} from '../actions';
import { saveZincReport } from '../../people/zinc-actions';
import { ApplicationFormPanel, type ApplicationFormRow } from './application-form-panel';
import { ApplicantFilesPanel } from './applicant-files-panel';
import { deleteCandidate, requestMissingItems, requestTraining, saveObservation } from '../applicant-actions';
import { missingItems } from '@/lib/missing-items';
import { observationContexts, overallLabels, ragLabels, ragTally, standards, type ObservationContext, type Overall, type Rating } from '@/lib/observation';
import { sendStarterPolicies } from '../../people/agreement-actions';
import { SubmitButton } from '@/components/submit-button';
import { STARTER_POLICIES, findPolicy, policyState, type PolicyState } from '@/lib/starter-policies';
import { docStateLabels, employmentContractLine, trainingAgreementLine } from '@/lib/journey-documents';
import type { ApplicantFile } from '@/lib/applicant-files';

export const metadata = { title: 'Application' };

const policyStateLabels: Record<PolicyState, string> = {
  missing: 'Awaiting document', ready: 'Ready to send', sent: 'Waiting for signature', countersign: 'Needs HR countersignature', signed: 'Signed',
};

/** What we need to do next for each line of the journey, as shown under "Our move". */
const NEXT_MOVE: Record<string, string> = {
  application_received: 'Review the completed application',
  interview_one: 'Hold the interview and record the decision',
  identity: 'Verify identity',
  right_to_work: 'Verify right to work',
  dbs: 'Record the DBS when it comes back',
  kcsie: 'Add the KCSIE certificate',
  allergies: 'Add the allergies and anaphylaxis certificate',
  contract: 'Send the contract and get it signed',
};

type Params = { club: string; applicationId: string };
type ApplicationRow = Application & {
  people: { id: string; first_name: string; last_name: string; email: string | null };
  vacancies: { title: string } | null;
};

export default async function ApplicationPage({ params, searchParams }: PageProps<Params>) {
  const { club: slug, applicationId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, ADMIN_ROLES);
  const hr = isHr(role);

  const [appResult, tasksResult, refsResult, blockersResult, formResult, { data: orgRow }, { data: trainingRows }, { data: nudgeRow }, { data: observationRow }] = await Promise.all([
    supabase
      .from('applications')
      .select('*, people ( id, first_name, last_name, email ), vacancies ( title )')
      .eq('org_id', club.id)
      .eq('id', applicationId)
      .maybeSingle(),
    supabase.from('application_tasks').select('*').eq('application_id', applicationId).order('position'),
    supabase.from('referee_requests').select('*').eq('application_id', applicationId).order('created_at'),
    supabase.rpc('start_blockers', { p_application: applicationId }),
    supabase
      .from('application_forms')
      .select('id, status, data, submitted_at, review_note, updated_at')
      .eq('application_id', applicationId)
      .maybeSingle(),
    // Training portal set-up: who gets asked, and when they were last asked about this person.
    supabase.from('organisations').select('training_contact_name, training_contact_email').eq('id', club.id).maybeSingle(),
    supabase.from('training_requests').select('sent_at, sent_to').eq('org_id', club.id).eq('application_id', applicationId)
      .order('sent_at', { ascending: false }).limit(1),
    // The last request or reminder emailed to them, and what it asked for.
    supabase.from('applicant_nudges').select('sent_at, items').eq('application_id', applicationId)
      .order('sent_at', { ascending: false }).limit(1).maybeSingle(),
    // The practical observation scorecard (row level security: HR and the owner only).
    hr
      ? supabase.from('practical_observations').select('context, observed_on, setting, observer, ratings, overall, notes, updated_at')
          .eq('org_id', club.id).eq('application_id', applicationId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const application = appResult.data as ApplicationRow | null;
  if (!application) notFound();
  const tasks = (tasksResult.data ?? []) as Task[];
  const referees = (refsResult.data ?? []) as RefereeRequest[];
  const blockers = (blockersResult.data ?? []) as string[];
  const applicationForm = formResult.data as ApplicationFormRow | null;
  // The "send the application pack" step was ticked off or marked not applicable with no form here: their form was done elsewhere (the old hub).
  const formDoneElsewhere = !applicationForm
    && tasks.some((t) => t.key === 'application_pack' && (t.status === 'done' || t.status === 'not_applicable'));

  // Asked for together, now we know whose application it is.
  // Files the applicant sent from their portal: row level security hides ID and right-to-work files from recruiters.
  // Starter policies: what is uploaded, and what this person has been sent. HR only (row level security agrees).
  const [{ data: fileRows }, { data: policyRows }, { data: sentRows }, { data: checkRows }, { data: screeningRows }, { data: reportRows }] = await Promise.all([
    supabase
      .from('documents')
      .select('id, kind, file_name, uploaded_at, review_status, review_note')
      .eq('org_id', club.id)
      .eq('person_id', application.people.id)
      .eq('from_applicant', true)
      .order('uploaded_at', { ascending: false }),
    hr
      ? supabase.from('document_templates').select('id, title, kind, version, is_active')
          .eq('org_id', club.id).eq('is_active', true)
      : Promise.resolve({ data: null }),
    hr
      ? supabase.from('signature_requests').select('id, title, status').eq('org_id', club.id).eq('person_id', application.people.id)
      : Promise.resolve({ data: null }),
    supabase.from('checks').select('type, status').eq('org_id', club.id).eq('person_id', application.people.id),
    // HR only: row level security returns nothing to recruiters.
    supabase.from('screening_requests').select('id, provider_request_id, status, checks, requested_at')
      .eq('org_id', club.id).eq('person_id', application.people.id).order('requested_at', { ascending: false }),
    // Zinc evidence already saved to their documents. HR only.
    hr
      ? supabase.from('documents').select('id, uploaded_at').eq('org_id', club.id).eq('person_id', application.people.id)
          .eq('kind', 'screening_report').order('uploaded_at', { ascending: false })
      : Promise.resolve({ data: null }),
  ]);
  const applicantFiles = (fileRows ?? []) as ApplicantFile[];
  const allTemplates = (policyRows ?? []) as { id: string; title: string; kind: string; version: number; is_active: boolean }[];
  const policyTemplates = allTemplates.filter((t) => t.kind === 'policy');
  const policySent = (sentRows ?? []) as { id: string; title: string; status: string }[];
  const personBase = `/${club.slug}/people/${application.people.id}`;
  const docWhere = { person: personBase, documents: `/${club.slug}/documents`, request: (id: string) => `${personBase}/agreements/${id}` };
  const contractLine = employmentContractLine(allTemplates, policySent, docWhere);
  const trainingLine = trainingAgreementLine(allTemplates, policySent, docWhere);
  const policies = STARTER_POLICIES.map((name) => ({
    name,
    state: policyState(name, Boolean(findPolicy(name, policyTemplates)), policySent),
  }));
  const policiesReady = policies.filter((p) => p.state === 'ready').length;

  const trainingContact = (orgRow?.training_contact_email as string | null)
    ? { name: ((orgRow?.training_contact_name as string | null) ?? 'the training contact'), email: orgRow?.training_contact_email as string }
    : null;
  const trainingAsked = ((trainingRows ?? []) as { sent_at: string; sent_to: string }[])[0] ?? null;

  const cookieStore = await cookies();
  const freshLinks = referees
    .map((r) => ({ referee: r, link: cookieStore.get(`reference-link-${r.id}`)?.value }))
    .filter((x): x is { referee: RefereeRequest; link: string } => Boolean(x.link));

  // The five stages: application, interview, vetting, training, contract (src/lib/hire-stages.ts).
  const checks = (checkRows ?? []) as { type: string; status: string }[];
  const contractSigned = contractLine.state === 'signed';
  const verifiedRefs = referees.filter((r) => r.status === 'verified').length;
  const { stages: hire, current } = hireStages({
    tasks, checks, blockers, contractSigned, references: { verified: verifiedRefs, required: club.required_references },
  });
  const stagesDone = hire.filter((st) => st.complete).length;
  const currentStage = hire.find((st) => st.key === current) ?? null;
  const taskOf = (key: string) => tasks.find((t) => t.key === key) ?? null;
  // The latest Zinc request that hasn't been cancelled, if HR has sent one.
  type Screening = { id: string; provider_request_id: string | null; status: string | null; checks: { type: string; status: string }[] | null; requested_at: string };
  const screening = ((screeningRows ?? []) as Screening[]).find((r) => r.status !== 'cancelled') ?? null;
  const zincFinished = Boolean(screening?.provider_request_id) && screening !== null && !isOpenScreening(screening);
  // Saved since this request was sent: the line is then done, with no button to save it again.
  const zincSaved = screening
    ? ((reportRows ?? []) as { id: string; uploaded_at: string }[]).find((d) => Date.parse(d.uploaded_at) >= Date.parse(screening.requested_at)) ?? null
    : null;
  const zincStatus = (type: string) => (screening?.checks ?? []).find((c) => c.type === type)?.status ?? null;
  const cleared = Boolean(application.start_approved_at);
  const person = application.people;

  // Everything still outstanding, in one list: what we need to do, and what we are waiting for.
  type Todo = { who: 'us' | 'them'; text: string; href: string };
  const todos: Todo[] = [];
  if (!cleared) {
    const fs = applicationForm?.status;
    if (!applicationForm && !formDoneElsewhere) todos.push({ who: 'us', text: 'Send the application form', href: '#form' });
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
      else if (ref.status === 'received') todos.push({ who: 'us', text: `Review the flagged reference from ${ref.referee_name}${hr ? '' : ' (HR)'}`, href: '#references' });
    }
    const refsShort = club.required_references - referees.length;
    if (refsShort > 0) todos.push({ who: 'us', text: `Add ${refsShort} more referee${refsShort === 1 ? '' : 's'}`, href: '#references' });

    // References have their own lines above, one per referee.
    for (const line of currentStage?.lines.filter((l) => !l.done && l.key !== 'references_requested') ?? []) {
      todos.push({ who: 'us', text: NEXT_MOVE[line.key] ?? line.label, href: `#stage-${currentStage!.key}` });
    }
    // Vetting and training list their own lines above, so the start requirements aren't repeated.
    if (blockers.length > 0 && current !== 'vetting' && current !== 'training') todos.push({ who: 'us', text: `Complete ${blockers.length} start ${blockers.length === 1 ? 'requirement' : 'requirements'}: ${blockers.map((b) => b.replace(/^(Check|Training): /, '').replace(/ completed in the last 12 months| in date/, '')).join(', ')}`, href: '#clearance' });
    if (blockers.length === 0) todos.push({ who: 'us', text: 'Approve their start', href: '#clearance' });
  }
  const ours = todos.filter((t) => t.who === 'us');
  const theirs = todos.filter((t) => t.who === 'them');
  // Worked out from what this page already loaded (no extra queries). Same rule as the send action uses.
  const missing = application.outcome === 'active' && person.email
    ? missingItems({
        formStatus: (applicationForm?.status as 'draft' | 'submitted' | 'changes_requested' | 'accepted' | undefined) ?? null,
        formDoneElsewhere,
        files: applicantFiles,
        refereeCount: referees.length,
        verifiedChecks: checks.filter((c) => c.status === 'verified').map((c) => c.type),
        zincCheck: Boolean(screening),
        toSign: hr ? policySent.filter((d) => d.status === 'awaiting_employee').length : null,
      })
    : [];
  const lastAsked = nudgeRow as { sent_at: string; items: string[] | null } | null;
  const askedRecently = Boolean(lastAsked && Date.now() - Date.parse(lastAsked.sent_at) < 86_400_000);
  // Items still missing that the last email asked for: we're waiting on them, not on us.
  const waitingOn = new Set(lastAsked?.items ?? []);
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
        eyebrow={currentStage ? `Stage ${hire.indexOf(currentStage) + 1} of ${hire.length} · ${currentStage.label}` : 'All five stages complete'}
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
        <div className={`summary-tile ${stagesDone === hire.length ? 'is-good' : ''}`}>
          <span>Stages</span>
          <strong>{stagesDone} of {hire.length}</strong>
          <meter className="progress" min={0} max={hire.length} value={stagesDone} />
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

      {missing.length > 0 && (
        <section className="ask-missing" aria-label={`Missing from ${person.first_name}`}>
          <header>
            <h2><Send size={16} aria-hidden="true" /> Missing from {person.first_name} <span>{missing.length}</span></h2>
            {lastAsked ? (
              <p className="asked-note">
                <Check size={14} aria-hidden="true" /> Emailed {formatDateTime(lastAsked.sent_at)}
                {lastAsked.items?.length ? `, asking ${person.first_name} to: ${lastAsked.items.join('; ')}.` : '.'}
                {' '}Waiting for {person.first_name}.
              </p>
            ) : (
              <p>They add these themselves on their own page. Untick anything you don’t want to ask for.</p>
            )}
          </header>
          <form className="form" action={requestMissingItems}>
            {hidden}
            <ul className="ask-list">
              {missing.map((m) => (
                <li key={m.key}>
                  <label className="checkbox">
                    <input type="checkbox" name="item" value={m.key} defaultChecked />
                    <span>{m.text}{waitingOn.has(m.text) && <small className="asked-tag"> asked {formatDate(lastAsked?.sent_at)}</small>}</span>
                  </label>
                </li>
              ))}
            </ul>
            <details className="inline-edit">
              <summary>Add a note to the email</summary>
              <label className="field">
                <span>Note (optional)</span>
                <textarea name="note" rows={2} maxLength={400} placeholder="e.g. We’d like you to start after half term." />
              </label>
            </details>
            <div className="button-row">
              <button className="button accent small" type="submit" disabled={askedRecently}>
                {lastAsked ? `Remind ${person.first_name}` : `Email ${person.first_name} to complete these`}
              </button>
              {askedRecently && <small className="muted">Another reminder can go tomorrow.</small>}
              <small className="muted">Goes to {person.email}, with a button that opens their page.</small>
            </div>
          </form>
        </section>
      )}

      <nav className="stepper" aria-label="Recruitment stages">
        {hire.map((st, i) => (
          <a
            key={st.key}
            href={`#stage-${st.key}`}
            className={`stepper-step ${st.complete ? 'is-done' : st.key === current ? 'is-current' : ''}`}
            aria-current={st.key === current ? 'step' : undefined}
          >
            <span className="stepper-dot">{st.complete ? <Check size={12} aria-hidden="true" /> : i + 1}</span>
            <span className="stepper-label">{st.label}</span>
            <span className="stepper-count">{st.done}/{st.total}</span>
          </a>
        ))}
      </nav>

      <div className="grid-sidebar">
        <div>
          <Panel title="New starter journey">
            {hire.map((st) => (
              <details
                className={`stage ${st.complete ? 'is-done' : st.key === current ? 'is-current' : ''}`}
                id={`stage-${st.key}`}
                key={st.key}
                open={st.key === current}
              >
                <summary>
                  <span className="stage-name">{st.label}</span>
                  <span className="stage-count">{st.complete ? 'All done' : `${st.done} of ${st.total} done`}</span>
                </summary>
                <ul className="steps">
                  {st.key === 'application' && (
                    <>
                      {(() => {
                        const task = taskOf('application_received');
                        return task && <TaskRow task={task} hr={hr} hidden={hidden} title="Application reviewed" />;
                      })()}
                      {referees.map((ref) => (
                        <StepLine
                          key={ref.id}
                          done={ref.status === 'verified'}
                          bad={ref.status === 'concern'}
                          title={`Reference: ${ref.referee_name}`}
                          meta={<span>{referenceStatusLabels[ref.status]}</span>}
                        >
                          {(ref.status === 'draft' || ref.status === 'sent') && (
                            <form action={sendReferenceRequest}>
                              {hidden}
                              <input type="hidden" name="reference_id" value={ref.id} />
                              <button className="button secondary small" type="submit">{ref.status === 'draft' ? 'Send request' : 'Send again'}</button>
                            </form>
                          )}
                          {ref.status === 'received' && <a className="button secondary small" href="#references">Review</a>}
                        </StepLine>
                      ))}
                      {referees.length < club.required_references && (
                        <StepLine done={false} title={`${club.required_references - referees.length} more referee${club.required_references - referees.length === 1 ? '' : 's'} needed`}>
                          <a className="button secondary small" href="#references">Add</a>
                        </StepLine>
                      )}
                    </>
                  )}

                  {st.key === 'interview' && (() => {
                    const task = taskOf('interview_one');
                    if (!task) return null;
                    if (task.status === 'done' || task.status === 'not_applicable') return <TaskRow task={task} hr={hr} hidden={hidden} title="Interview" />;
                    return (
                      <StepLine done={false} title="Interview">
                        <form className="button-row" action={recordInterview}>
                          {hidden}
                          <input type="hidden" name="task_id" value={task.id} />
                          <select name="format" defaultValue="" aria-label="How the interview was held" required>
                            <option value="" disabled>How was it held?</option>
                            <option value="in_person">In person</option>
                            <option value="telephone">Telephone</option>
                            <option value="video">Video call</option>
                          </select>
                          <button className="button accent small" type="submit" name="result" value="pass">Pass</button>
                          <button className="button secondary small" type="submit" name="result" value="hold">Hold</button>
                          <button className="button danger small" type="submit" name="result" value="decline">Decline</button>
                        </form>
                      </StepLine>
                    );
                  })()}

                  {st.key === 'vetting' && (
                    <>
                      {VETTING_CHECKS.map((c) => {
                        const status = checks.find((k) => k.type === c.type)?.status ?? 'pending';
                        const verified = status === 'verified';
                        const zinc = c.type === 'right_to_work' ? zincStatus('right-to-work-check') : c.type === 'dbs' ? zincStatus('criminal-check') : null;
                        return (
                          <StepLine
                            key={c.type}
                            done={verified}
                            title={c.label}
                            meta={
                              <>
                                {verified && <span>Verified</span>}
                                {zinc && !verified && <span>Zinc: {zinc.replace(/-/g, ' ')}</span>}
                                {!hr && !verified && <span><Lock size={11} aria-hidden="true" /> HR</span>}
                              </>
                            }
                          >
                            {hr && !verified && (c.type === 'dbs' ? (
                              <Link className="button secondary small" href={`${personBase}?tab=checks`}>Record DBS</Link>
                            ) : (
                              <form action={verifyStartCheck}>
                                {hidden}
                                <input type="hidden" name="type" value={c.type} />
                                <QuickButton to="done" className="button accent small">Verified</QuickButton>
                              </form>
                            ))}
                          </StepLine>
                        );
                      })}
                      {hr && (
                        <StepLine
                          done={Boolean(zincSaved)}
                          title="Zinc evidence"
                          meta={<span>{zincSaved ? `Saved ${formatDate(zincSaved.uploaded_at)}` : !screening ? 'Not sent' : zincFinished ? 'Ready to save' : 'In progress'}</span>}
                        >
                          {zincSaved ? (
                            <Link className="button secondary small" href={`${personBase}/documents/${zincSaved.id}`}><Lock size={13} aria-hidden="true" /> Open</Link>
                          ) : screening && zincFinished ? (
                            <form action={saveZincReport}>
                              <input type="hidden" name="club" value={club.slug} />
                              <input type="hidden" name="person_id" value={person.id} />
                              <input type="hidden" name="screening_id" value={screening.id} />
                              <SubmitButton className="button secondary small" pendingText="Saving…">Save to profile</SubmitButton>
                            </form>
                          ) : (
                            <Link className="button secondary small" href={`${personBase}?tab=checks`}>{screening ? 'Open Zinc checks' : 'Send Zinc checks'}</Link>
                          )}
                        </StepLine>
                      )}
                    </>
                  )}

                  {st.key === 'training' && st.lines.map((line) => (
                    <StepLine key={line.key} done={line.done} title={line.label} meta={line.done ? <span>In date</span> : undefined}>
                      {!line.done && <Link className="button secondary small" href={`${personBase}?tab=training`}>Add certificate</Link>}
                    </StepLine>
                  ))}

                  {st.key === 'contract' && (
                    <StepLine
                      done={st.complete}
                      title="Employment contract"
                      meta={<span>{st.complete ? 'Signed' : hr ? docStateLabels[contractLine.state] : 'HR sends the contract'}</span>}
                    >
                      {hr && !st.complete && (
                        <Link className="button secondary small" href={contractLine.href}>
                          {contractLine.state === 'ready' ? 'Preview and send' : 'Open'}
                        </Link>
                      )}
                    </StepLine>
                  )}
                </ul>
              </details>
            ))}
          </Panel>

          {hr && (() => {
            const obs = observationRow as {
              context: ObservationContext; observed_on: string; setting: string | null; observer: string | null;
              ratings: Record<string, Rating | undefined>; overall: Overall | null; notes: string | null; updated_at: string;
            } | null;
            const obsParam = param(query.obs);
            const context: ObservationContext =
              obsParam === 'wraparound' || obsParam === 'schools' ? obsParam : (obs?.context ?? 'schools');
            const ratings: Record<string, Rating | undefined> = obs && obs.context === context ? obs.ratings : {};
            const tally = ragTally(ratings, context);
            return (
              <>
                <div id="observation" />
                <Panel
                  title="Practical observation"
                  description="HR only. Watch them deliver a session, then rate each standard and note what you saw."
                >
                  {obs && (
                    <p className={`obs-summary${obs.overall ? ` is-${obs.overall}` : ''}`}>
                      {obs.overall ? <strong>{overallLabels[obs.overall]}</strong> : <strong>No overall view yet</strong>}
                      <span>{observationContexts[obs.context]} · {formatDate(obs.observed_on)}{obs.observer ? ` · ${obs.observer}` : ''}</span>
                      <span className="obs-dots"><i className="is-green">{tally.green}</i><i className="is-amber">{tally.amber}</i><i className="is-red">{tally.red}</i></span>
                    </p>
                  )}
                  <form className="form obs-form" action={saveObservation}>
                    {hidden}
                    <div className="chips" role="group" aria-label="Type of session">
                      {(Object.keys(observationContexts) as ObservationContext[]).map((c) => (
                        <Link key={c} className="chip" href={`?obs=${c}#observation`} scroll={false} aria-current={c === context ? 'true' : undefined}>
                          {observationContexts[c]}
                        </Link>
                      ))}
                    </div>
                    <input type="hidden" name="context" value={context} />
                    <div className="form-row sc-session">
                      <Field label="Date"><input type="date" name="observed_on" required defaultValue={obs?.observed_on ?? ''} /></Field>
                      <Field label="School or setting"><input name="setting" maxLength={120} defaultValue={obs?.setting ?? ''} /></Field>
                      <Field label="Observed by"><input name="observer" maxLength={120} defaultValue={obs?.observer ?? ''} /></Field>
                    </div>
                    <ol className="sc">
                      {standards[context].map((st, i) => {
                        const r = ratings[st.key];
                        return (
                          <li key={st.key} className="sc-row">
                            <div className="sc-head has-note">
                              <span className="sc-n">{i + 1}</span>
                              <span className="sc-text"><strong>{st.title}</strong><small>{st.look}</small></span>
                              <span className="sc-seg" role="group" aria-label={`Rating for ${st.title}`}>
                                {(['green', 'amber', 'red'] as const).map((rag) => (
                                  <label key={rag} className={`is-${rag}`} title={ragLabels[rag]}>
                                    <input type="radio" name={`rag.${st.key}`} value={rag} defaultChecked={r?.rag === rag} />
                                    <span>{rag === 'green' ? 'G' : rag === 'amber' ? 'A' : 'R'}</span>
                                  </label>
                                ))}
                              </span>
                              <input className="sc-note" name={`note.${st.key}`} maxLength={1000} defaultValue={r?.note ?? ''} placeholder="Note" aria-label={`Notes: ${st.title}`} autoComplete="off" />
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    <div className="sc-foot">
                      <span className="sc-label">Overall</span>
                      <span className="sc-seg is-words" role="group" aria-label="Overall">
                        {(Object.keys(overallLabels) as Overall[]).map((o) => (
                          <label key={o} className={`is-${o}`}>
                            <input type="radio" name="overall" value={o} defaultChecked={obs?.overall === o} />
                            <span>{overallLabels[o]}</span>
                          </label>
                        ))}
                      </span>
                    </div>
                    <Field label="Notes and next steps">
                      <textarea name="notes" rows={2} maxLength={4000} defaultValue={obs?.notes ?? ''} />
                    </Field>
                    <div className="button-row"><button className="button accent small" type="submit">Save observation</button></div>
                  </form>
                </Panel>
              </>
            );
          })()}

          <div id="references" />
          <Panel
            title="References"
            description={`${verifiedRefs} of ${club.required_references} verified. A reference verifies itself when the referee sends it, unless it raises something for HR.`}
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
                    <div className="button-row">
                      {hr && (
                        <a className="button secondary small" href={`${personBase}/references/${ref.id}`}>
                          <Lock size={13} aria-hidden="true" /> Reference PDF
                        </a>
                      )}
                      {ref.status === 'verified' && !ref.review_notes && <small className="muted">Verified when the referee sent it</small>}
                      {hr && <small className="muted">Kept in their secure documents</small>}
                    </div>
                    <details className="inline-edit">
                      <summary>Read the answers</summary>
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
                    </details>
                  </>
                )}

                {ref.status === 'received' && hr && (
                  <form className="row-form" action={reviewReference}>
                    {hidden}
                    <input type="hidden" name="reference_id" value={ref.id} />
                    <input name="review_notes" maxLength={4000} placeholder="Note (optional)" aria-label="Review note" />
                    <button className="button accent small" name="status" value="verified" type="submit">Verify</button>
                    <button className="button danger small" name="status" value="concern" type="submit">Raise a concern</button>
                  </form>
                )}
                {ref.status === 'received' && !hr && <p className="small muted"><Lock size={11} aria-hidden="true" /> An HR manager or owner reviews this one.</p>}
                {ref.review_notes && <p className="small muted">Review: {ref.review_notes}</p>}
              </div>
            ))}
            <details className="inline-edit panel-body">
              <summary>Add a referee</summary>
              <form className="row-form" action={addReferee}>
                {hidden}
                <input name="referee_name" maxLength={120} placeholder="Name" aria-label="Name" required />
                <input name="referee_email" type="email" maxLength={254} placeholder="Email" aria-label="Email" required />
                <input name="referee_org" maxLength={120} placeholder="Organisation" aria-label="Organisation" />
                <input name="relationship" maxLength={120} placeholder="Relationship, e.g. Line manager" aria-label="Relationship" />
                <button className="button accent small" type="submit">Add</button>
              </form>
            </details>
          </Panel>

          <div id="form" />
          <ApplicationFormPanel hidden={hidden} form={applicationForm} applicantEmail={person.email} doneElsewhere={formDoneElsewhere} />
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
              title="Documents to sign"
              description={`${policies.filter((p) => p.state === 'signed').length + (contractLine.state === 'signed' ? 1 : 0)} of ${policies.length + 1} signed`}
            >
              <ul className="pol-list">
                {[contractLine, ...(trainingLine ? [trainingLine] : [])].map((d) => (
                  <li key={d.name} className={`is-${d.state === 'countersign' ? 'ready' : d.state}`}>
                    <span>{d.name}{d.state === 'optional' && <small> (only if a course is funded)</small>}</span>
                    <Link href={d.href}>{d.state === 'ready' || d.state === 'optional' ? 'Send' : docStateLabels[d.state]}</Link>
                  </li>
                ))}
                {policies.map((p) => (
                  <li key={p.name} className={`is-${p.state}`}>
                    <span>{p.name}</span>
                    {p.state === 'missing' ? (
                      <Link href={`/${club.slug}/documents`}>Awaiting document</Link>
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

          <Panel title="Outcome">
            <form className="form panel-body" action={updateApplication}>
              {hidden}
              <input type="hidden" name="stage" value={application.stage} />
              <div className="stage-row">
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

        </div>
      </div>
    </HubShell>
  );
}

/** One line of a stage that isn't a stored step: a referee, a check, a certificate or the contract. */
function StepLine({ done, bad, title, meta, children }: { done: boolean; bad?: boolean; title: string; meta?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className={`step ${bad ? 'is-bad' : done ? 'is-done' : ''}`}>
      <span className="step-dot" aria-hidden="true">{done ? <Check size={12} /> : null}</span>
      <div className="step-body">
        <div className="step-title">{title}</div>
        {meta && <div className="task-meta">{meta}</div>}
      </div>
      {children && <div className="step-actions">{children}</div>}
    </li>
  );
}

/** A stored step, kept to a tick and one button: done or not, and for a decision, how it went. */
function TaskRow({ task, hr, hidden, title }: { task: Task; hr: boolean; hidden: React.ReactNode; title?: string }) {
  const hrOnly = task.queue === 'vetting' || task.queue === 'safeguarding';
  const canEdit = hr || !hrOnly;
  const done = task.status === 'done' || task.status === 'not_applicable';
  const state = done
    ? task.decision && task.result !== 'pass' && task.status === 'done' ? 'is-bad' : 'is-done'
    : task.status === 'in_progress' ? 'is-progress' : '';
  const quick = (status: 'todo' | 'done', result?: 'pass' | 'hold' | 'decline') => (
    <form action={quickTask}>
      {hidden}
      <input type="hidden" name="task_id" value={task.id} />
      <input type="hidden" name="status" value={status} />
      {result && <input type="hidden" name="result" value={result} />}
      <QuickButton to={status === 'done' && result !== 'hold' && result !== 'decline' ? 'done' : 'todo'} className={`button small ${status === 'todo' ? 'secondary' : result === 'decline' ? 'danger' : result === 'hold' ? 'secondary' : 'accent'}`}>
        {status === 'todo' ? 'Undo' : result ? taskResultLabels[result] : 'Done'}
      </QuickButton>
    </form>
  );

  return (
    <li className={`step ${state}`}>
      <span className="step-dot" aria-hidden="true">{done ? <Check size={12} /> : null}</span>
      <div className="step-body">
        <div className="step-title">{title ?? task.title}</div>
        {(done || task.note || (hrOnly && !hr)) && (
          <div className="task-meta">
            {task.status === 'not_applicable' && <span>Not applicable</span>}
            {task.decision && task.result !== 'pending' && <span>{taskResultLabels[task.result]}</span>}
            {task.completed_at && <span>{formatDate(task.completed_at)}</span>}
            {task.note && <span>{task.note}</span>}
            {hrOnly && !hr && <span><Lock size={11} aria-hidden="true" /> HR</span>}
          </div>
        )}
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
    </li>
  );
}
