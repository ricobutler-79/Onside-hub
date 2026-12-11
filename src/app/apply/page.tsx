import Link from 'next/link';
import { ArrowRight, BadgeCheck, Check, CircleCheck, Circle, ClipboardCheck, Clock, FileUp, IdCard, RotateCcw, UserRound, UsersRound } from 'lucide-react';
import { ApplicantShell } from '@/components/applicant-shell';
import { MyPayCard, type MyPay } from '@/components/my-pay';
import { Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { loadSchoolNav } from '@/lib/school-nav';
import { SchoolNav } from '@/components/school-nav';
import { SchoolStatements, type SchoolStatementRow } from '@/components/school-statements';
import { formatDate, formatDays, signatureStatus } from '@/lib/labels';
import type { SignatureRequest } from '@/lib/types';
import { formStatus, type FormStatus } from '@/lib/form-status';
import { applicantFileSlots, reviewLabels, slotState, type ApplicantFile } from '@/lib/applicant-files';
import { missingItems, REFEREES_NEEDED } from '@/lib/missing-items';
import { removeMyReferee, saveMyReferee, uploadApplicantFile } from './actions';

export const metadata = { title: 'Your applications' };

type OpenApp = { application_id: string; club_name: string; references_needed: number; zinc_check: boolean };
type MyReferee = { id: string; application_id: string; referee_name: string; referee_email: string; referee_org: string | null; relationship: string | null; can_change: boolean };
type Row = { id: string; role_title: string; club_name: string; status: FormStatus; updated_at: string };

type StatementRow = SchoolStatementRow;

type DocRow = Pick<SignatureRequest, 'id' | 'title' | 'legal_entity' | 'status' | 'sent_at'>;

export default async function ApplicantHomePage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  const [formsResult, docsResult, leaveResult, statementsResult, shiftsResult, idResult, payResult, filesResult] = await Promise.all([
    supabase.from('application_forms').select('id, role_title, club_name, status, updated_at')
      .order('created_at', { ascending: false }),
    supabase.from('signature_requests').select('id, title, legal_entity, status, sent_at')
      .neq('status', 'voided').order('sent_at', { ascending: false }),
    supabase.from('leave_balances').select('remaining_days').gte('ends_on', new Date().toISOString().slice(0, 10)).limit(1),
    // school contacts: their site's published profit share statements (current versions)
    supabase.from('profit_statements').select('id, month, version, school_share_pence, published_at, snapshot->>site')
      .is('superseded_at', null).order('month', { ascending: false }).limit(36),
    supabase.from('shifts').select('id', { count: 'exact', head: true })
      .eq('status', 'planned').gte('shift_date', new Date().toISOString().slice(0, 10)),
    supabase.rpc('my_onside_id'),
    // staff: their own pay for the current pay period
    supabase.rpc('my_pay'),
    // candidates: the files they have sent us themselves, and what HR said about each
    supabase.from('documents').select('id, kind, file_name, uploaded_at, review_status, review_note')
      .eq('from_applicant', true).order('uploaded_at', { ascending: false }),
  ]);
  const files = (filesResult.data ?? []) as ApplicantFile[];
  // Candidates: their open application (also for people moved from the old hub with no form here) and the referees they gave.
  const [{ data: appRows }, { data: refRows }, { data: myChecks }] = await Promise.all([
    supabase.rpc('my_open_applications'),
    supabase.rpc('my_referees'),
    // Their own checks (row level security lets them see only their own): vetted ones aren't asked for again.
    supabase.from('checks').select('type').eq('status', 'verified'),
  ]);
  const openApp = ((appRows ?? []) as OpenApp[])[0] ?? null;
  const myReferees = ((refRows ?? []) as MyReferee[]).filter((r) => r.application_id === openApp?.application_id);
  // Staff: their own details to check and confirm (none for applicants and school contacts).
  const { data: detailRows } = await supabase.rpc('my_details');
  const myDetails = (detailRows ?? []) as { first_name: string; confirmed_at: string | null }[];
  const detailsToCheck = myDetails.find((d) => !d.confirmed_at);
  // Staff: their own observations (none for applicants and school contacts). One needing them comes first.
  const { data: observationRows } = await supabase.rpc('my_observations');
  const myObservations = (observationRows ?? []) as { id: string; status: string; self_at: string | null; read_at: string | null }[];
  const observationToDo = myObservations.find((o) => (o.status === 'shared' ? !o.read_at : !o.self_at));
  const pay = ((payResult.data ?? []) as MyPay[])[0];
  const hasOnsideId = ((idResult.data ?? []) as unknown[]).length > 0;
  const upcomingShifts = shiftsResult.count ?? 0;
  const statements = (statementsResult.data ?? []) as StatementRow[];
  // School contacts, when Onside has turned on draft review for their site: unpublished months to look over.
  const { data: reviewRows } = await supabase.rpc('school_review_months');
  const reviews: StatementRow[] = ((reviewRows ?? []) as { month_id: string; site: string; month: string; school_share_pence: number }[])
    .map((r) => ({ id: r.month_id, month: r.month, version: 1, school_share_pence: Number(r.school_share_pence), published_at: '', site: r.site }));
  // School contacts: the year so far, worked out in the database from published statements only.
  const { data: yearRows } = statements.length
    ? await supabase.from('profit_share_report').select('year_start, school_share_to_date_pence').order('month', { ascending: false }).limit(1)
    : { data: null };
  const yearSoFar = ((yearRows ?? []) as { year_start: number; school_share_to_date_pence: number }[])[0];
  const leave = (leaveResult.data ?? [])[0] as { remaining_days: number } | undefined;
  const forms = (formsResult.data ?? []) as Row[];
  const documents = (docsResult.data ?? []) as DocRow[];
  const toSign = documents.filter((d) => d.status === 'awaiting_employee').length;

  // Candidates: where they are and the one thing to do next.
  const openForm = forms.find((f) => f.status === 'draft' || f.status === 'changes_requested');
  const firstToSign = documents.find((d) => d.status === 'awaiting_employee');
  // Files to send: one slot each for CV, photo ID, right to work and qualifications.
  const allSlots = applicantFileSlots.map((slot) => {
    const sent = files.filter((f) => f.kind === slot.kind);
    return { ...slot, sent, state: slotState(sent) };
  });
  // ID and right to work are done through Zinc, never uploaded here: those boxes only show for files already sent.
  const slots = allSlots.filter((slot) => !((slot.kind === 'identity' || slot.kind === 'right_to_work') && slot.sent.length === 0));
  const essential = slots.filter((slot) => slot.kind !== 'qualification');
  const filesDone = essential.every((slot) => slot.state === 'waiting' || slot.state === 'accepted');
  const filesBack = slots.filter((slot) => slot.state === 'returned').length;
  const uploadTo = forms[0]?.id;
  const isCandidate = forms.length > 0 || Boolean(openApp);
  const refsNeeded = Math.max(openApp?.references_needed ?? REFEREES_NEEDED, REFEREES_NEEDED);
  // What we still need from them, worked out the same way as HR's "Ask for missing items".
  const stillNeeded = openApp ? missingItems({
    formStatus: (forms[0]?.status as 'draft' | 'submitted' | 'changes_requested' | 'accepted' | undefined) ?? null,
    formDoneElsewhere: forms.length === 0,
    files,
    refereeCount: myReferees.length,
    verifiedChecks: ((myChecks ?? []) as { type: string }[]).map((c) => c.type),
    zincCheck: Boolean(openApp?.zinc_check),
    toSign,
  }) : [];
  const neededHref = (key: string) => key === 'form' && openForm ? `/apply/${openForm.id}`
    : key.startsWith('file_') ? '#files' : key === 'referees' ? '#referees' : key === 'sign' && firstToSign ? `/apply/sign/${firstToSign.id}` : null;
  const showReferees = Boolean(openApp) && !openForm;

  const journey = isCandidate ? [
    { label: 'Application', done: !openForm, current: Boolean(openForm) },
    { label: 'Your documents', done: filesDone, current: !openForm && !filesDone },
    { label: 'Checks', done: documents.length > 0, current: !openForm && filesDone && documents.length === 0 },
    { label: 'Sign', done: documents.length > 0 && toSign === 0, current: toSign > 0 },
  ] : [];
  const next = openForm
    ? { title: openForm.status === 'draft' ? 'Complete your application' : 'Update your application', text: `${openForm.role_title} · ${openForm.club_name}. You can save and come back at any time.`, href: `/apply/${openForm.id}`, label: 'Continue' }
    : firstToSign
      ? { title: 'Sign your documents', text: `${toSign} waiting for your signature.`, href: `/apply/sign/${firstToSign.id}`, label: 'Read and sign' }
      : filesBack > 0
        ? { title: 'We need another copy', text: 'One of the files you sent wasn’t clear enough. See the note below and send it again.', href: '#files', label: 'See what’s needed' }
        : isCandidate && !filesDone
          ? { title: 'Send us your CV', text: 'Your CV. We’ll check your ID and right to work securely through Zinc later, so please don’t send them here.', href: '#files', label: 'Add your CV' }
          : showReferees && myReferees.length < refsNeeded
            ? { title: 'Add your referees', text: `We need ${refsNeeded} people who can tell us about you, ideally a recent employer, teacher or manager.`, href: '#referees', label: 'Add referees' }
          : isCandidate
            ? { title: 'Thank you, we have everything for now', text: 'We’re checking what you’ve sent and will be in touch about the next step. There’s nothing you need to do right now.', href: null, label: '' }
            : null;

  return (
    <ApplicantShell email={email}>
      <PageHeading eyebrow="Onside portal" title={(statements.length || reviews.length) && !forms.length && !documents.length ? 'Your profit share statements' : 'Your applications and documents'}>
        {hasOnsideId && <Link className="button danger" href="/apply/id"><IdCard size={16} aria-hidden="true" /> Your Onside ID</Link>}
        {myDetails.length > 0 && !detailsToCheck && <Link className="button secondary" href="/apply/details"><UserRound size={16} aria-hidden="true" /> Your details</Link>}
        {myObservations.length > 0 && <Link className="button secondary" href="/apply/observations"><ClipboardCheck size={16} aria-hidden="true" /> Your observations</Link>}
        {upcomingShifts > 0 && <Link className="button secondary" href="/apply/rota">Your shifts · {upcomingShifts} coming up</Link>}
        {leave && <Link className="button secondary" href="/apply/leave">Annual leave · {formatDays(leave.remaining_days)} left</Link>}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      {(statements.length > 0 || reviews.length > 0) && <SchoolNav items={await loadSchoolNav(supabase)} current="overview" />}
      {detailsToCheck && (
        <section className="sent-next dc-nudge">
          <div>
            <h2>Hi {detailsToCheck.first_name}, please check your details</h2>
            <p>Two minutes on your phone: make sure your number, address and emergency contact are right.</p>
          </div>
          <Link className="button danger" href="/apply/details"><BadgeCheck size={18} aria-hidden="true" /> Check my details</Link>
        </section>
      )}
      {observationToDo && (
        <section className="sent-next dc-nudge">
          <div>
            <h2>{observationToDo.status === 'shared' ? 'Your observation is ready to read' : 'You have an observation coming up'}</h2>
            <p>{observationToDo.status === 'shared'
              ? 'See what your observer saw, add your own thoughts and tick that you’ve read it.'
              : 'Two minutes on your phone: tell us your strengths and the one thing you’d most like to get better at.'}</p>
          </div>
          <Link className="button danger" href={`/apply/observations/${observationToDo.id}`}>
            <ClipboardCheck size={18} aria-hidden="true" /> {observationToDo.status === 'shared' ? 'Read my observation' : 'Fill in my self-assessment'}
          </Link>
        </section>
      )}
      {pay && <MyPayCard pay={pay} />}
      {next && (
        <section className="journey">
          <ol className="journey-steps">
            {journey.map((step, i) => (
              <li key={step.label} className={step.done ? 'is-done' : step.current ? 'is-current' : ''}>
                <span className="journey-dot">{step.done ? <Check size={13} aria-hidden="true" /> : i + 1}</span>
                {step.label}
              </li>
            ))}
          </ol>
          <div className="journey-next">
            <div>
              <h2>{next.title}</h2>
              <p>{next.text}</p>
            </div>
            {next.href && (
              <Link className="button danger" href={next.href}>
                {next.label} <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
          {stillNeeded.length > 0 && (
            <div className="still-needed">
              <h3>Still needed from you</h3>
              <ul>
                {stillNeeded.map((item) => {
                  const href = neededHref(item.key);
                  return (
                    <li key={item.key}>
                      <Circle size={14} aria-hidden="true" />
                      {href ? <Link href={href}>{item.text}</Link> : <span>{item.text}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}
      {(uploadTo || openApp) && (
        <section className="up" id="files" aria-label="Your documents">
          <header className="up-head">
            <div>
              <h2>Your documents</h2>
              <p>A clear phone photo or a PDF is fine. Only the people handling your application can open these.</p>
            </div>
            <span className="up-count"><b>{essential.filter((slot) => slot.state === 'waiting' || slot.state === 'accepted').length}</b> of {essential.length} sent</span>
          </header>
          <div className="up-grid">
            {slots.map((slot) => {
              const Icon = slot.state === 'accepted' ? CircleCheck : slot.state === 'waiting' ? Clock : slot.state === 'returned' ? RotateCcw : FileUp;
              const note = slot.sent.find((f) => f.review_status === 'returned' && f.review_note)?.review_note;
              const canAdd = slot.state === 'empty' || slot.state === 'returned' || slot.many;
              return (
                <article key={slot.kind} className={`up-card is-${slot.state}`}>
                  <span className="up-icon"><Icon size={20} aria-hidden="true" /></span>
                  <div className="up-body">
                    <h3>{slot.title}{slot.kind === 'qualification' && <small>Optional</small>}</h3>
                    <p>{slot.help}</p>
                    {slot.state === 'returned' && note && <p className="up-note"><strong>What we need:</strong> {note}</p>}
                    {slot.sent.length > 0 && (
                      <ul className="up-files">
                        {slot.sent.map((f) => (
                          <li key={f.id}>
                            <span>{f.file_name}<small>Sent {formatDate(f.uploaded_at)}</small></span>
                            <Pill tone={reviewLabels[f.review_status].tone}>{reviewLabels[f.review_status].label}</Pill>
                          </li>
                        ))}
                      </ul>
                    )}
                    {canAdd && (
                      <form className="up-form" action={uploadApplicantFile}>
                        {uploadTo
                          ? <input type="hidden" name="form_id" value={uploadTo} />
                          : <input type="hidden" name="application_id" value={openApp?.application_id} />}
                        <input type="hidden" name="kind" value={slot.kind} />
                        <label className="visually-hidden" htmlFor={`file-${slot.kind}`}>Choose a file for {slot.title}</label>
                        <input id={`file-${slot.kind}`} name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/heic,.heic" required />
                        <button className="button secondary small" type="submit">
                          {slot.state === 'returned' ? 'Send a new copy' : slot.sent.length ? 'Add another' : 'Send'}
                        </button>
                      </form>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {showReferees && openApp && (
        <section className="up" id="referees" aria-label="Your referees">
          <header className="up-head">
            <div>
              <h2>Your referees</h2>
              <p>People who can tell us about you, ideally a recent employer, teacher or manager. Please let them know we’ll be in touch.</p>
            </div>
            <span className="up-count"><b>{Math.min(myReferees.length, refsNeeded)}</b> of {refsNeeded} added</span>
          </header>
          <div className="ref-list">
            {myReferees.map((r) => (
              <article key={r.id} className="ref-card">
                <div className="ref-who">
                  <UsersRound size={18} aria-hidden="true" />
                  <div>
                    <strong>{r.referee_name}</strong>
                    <small>{[r.relationship, r.referee_org, r.referee_email].filter(Boolean).join(' · ')}</small>
                  </div>
                  {!r.can_change && <Pill tone="good">We’ve contacted them</Pill>}
                </div>
                {r.can_change && (
                  <details className="inline-edit">
                    <summary>Change or remove</summary>
                    <form className="form" action={saveMyReferee}>
                      <input type="hidden" name="application_id" value={openApp.application_id} />
                      <input type="hidden" name="referee_id" value={r.id} />
                      <RefereeFields r={r} />
                      <div className="button-row"><button className="button secondary small" type="submit">Save changes</button></div>
                    </form>
                    <form action={removeMyReferee}>
                      <input type="hidden" name="referee_id" value={r.id} />
                      <button className="button secondary small" type="submit">Remove this referee</button>
                    </form>
                  </details>
                )}
              </article>
            ))}
            <form className="form ref-add" action={saveMyReferee}>
              <input type="hidden" name="application_id" value={openApp.application_id} />
              <h3>{myReferees.length ? 'Add another referee' : 'Add a referee'}</h3>
              <RefereeFields />
              <div className="button-row"><button className="button danger" type="submit">Save referee</button></div>
            </form>
          </div>
        </section>
      )}
      {documents.length > 0 && (
        <Panel title={toSign ? `${toSign} document${toSign === 1 ? '' : 's'} to sign` : 'Your documents'}>
          <table className="table">
            <tbody>
              {documents.map((d) => {
                const status = signatureStatus(d.status);
                return (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/apply/sign/${d.id}`}>{d.title}</Link>
                      <small>{d.legal_entity} · sent {formatDate(d.sent_at)}</small>
                    </td>
                    <td>
                      <Pill tone={d.status === 'awaiting_employee' ? 'warn' : status.tone}>
                        {d.status === 'awaiting_employee' ? 'Please sign' : status.label}
                      </Pill>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
      <SchoolStatements statements={statements} yearSoFar={yearSoFar}
        statementHref={(id) => `/apply/statements/${id}`} pdfHref={(id) => `/apply/statements/${id}/download`} reportHref="/apply/statements/report" />
      {reviews.length > 0 && (
        <>
          <h2 className="preview-rule">Drafts for review <small>Not confirmed. These months have not been published and their figures may change.</small></h2>
          <SchoolStatements draft draftLabel="Draft for review, not confirmed" statements={reviews}
            statementHref={(id) => `/apply/statements/draft/${id}`} reportHref="/apply/statements/report?preview=1" />
        </>
      )}
      {(forms.length > 0 || (!leave && documents.length === 0 && statements.length === 0 && reviews.length === 0 && myDetails.length === 0 && myObservations.length === 0)) && (
        <Panel title={forms.length ? 'Your applications' : 'Nothing here yet'}>
          {forms.length === 0 ? (
            <p className="empty">
              There isn’t an application linked to {email}. If you were expecting one, contact the club that invited you.
            </p>
          ) : (
            <table className="table">
              <tbody>
                {forms.map((f) => {
                  const status = formStatus(f.status);
                  return (
                    <tr key={f.id}>
                      <td>
                        <Link href={`/apply/${f.id}`}>{f.role_title}</Link>
                        <small>{f.club_name} · updated {formatDate(f.updated_at)}</small>
                      </td>
                      <td><Pill tone={status.tone}>{status.applicantLabel}</Pill></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
      )}
    </ApplicantShell>
  );
}

function RefereeFields({ r }: { r?: MyReferee }) {
  return (
    <>
      <label className="field"><span>Full name</span><input name="name" required maxLength={120} defaultValue={r?.referee_name} autoComplete="off" /></label>
      <label className="field"><span>Email address</span><input name="email" type="email" required maxLength={254} defaultValue={r?.referee_email} autoComplete="off" /></label>
      <label className="field"><span>How they know you</span><input name="relationship" required maxLength={120} defaultValue={r?.relationship ?? ''} placeholder="e.g. Manager at my café job" /></label>
      <label className="field"><span>Organisation (optional)</span><input name="org" maxLength={120} defaultValue={r?.referee_org ?? ''} /></label>
    </>
  );
}
