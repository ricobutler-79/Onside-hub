import Link from 'next/link';
import { LinkPending } from '@/components/link-pending';
import { notFound } from 'next/navigation';
import { ArrowRight, Camera, ClipboardCheck, FileText, KeyRound, Lock, LockOpen, Upload, CalendarRange } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { SubmitButton } from '@/components/submit-button';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { ADMIN_ROLES, isHr, requireMember, vaultOpenUntil, vaultUnlockPath } from '@/lib/auth';
import {
  checkStatusLabels,
  checkTone,
  checkTypeLabels,
  documentKindLabels,
  formatDate,
  mandatoryChecks,
  outcomeLabels,
  personStatusLabels,
  restrictedDocuments,
  stageLabels,
  workAreaLabels,
  referenceStatusLabels,
} from '@/lib/labels';
import type { Application, Check, CheckStatus, DocumentRecord, PassportExemption, Person, PersonDetails, Qualification, ReferenceStatus, Vacancy } from '@/lib/types';
import {
  deleteDocument, deleteQualification, removeStaffPhoto, invitePerson, savePersonDetails, saveQualification, setPassportExemption, startApplication, updateCheck, updatePerson, uploadDocument, uploadStaffPhoto,
} from '../actions';
import { PersonFields } from '../person-fields';
import { PassportIcons, StaffPassport } from '@/components/staff-passport';
import { QUALIFICATION_CATEGORIES, TRAINING_ITEMS, categoryExpires, staffPassport } from '@/lib/compliance';
import { describeScreening, type ScreeningRow } from '@/lib/zinc-labels';
import { BackgroundChecks } from './background-checks';
import { StartFile, type StartLine } from '@/components/start-file';
import { STARTER_POLICIES, findPolicy, policyState } from '@/lib/starter-policies';
import { isTrainingAgreement } from '@/lib/starter-documents';
import { AgreementsPanel } from './agreements-panel';
import type { DocumentTemplate, SignatureRequest } from '@/lib/types';

export const metadata = { title: 'Person' };

type Params = { club: string; personId: string };

export default async function PersonPage({ params, searchParams }: PageProps<Params>) {
  const { club: slug, personId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations, mfaAt } = await requireMember(slug, ADMIN_ROLES);
  const hr = isHr(role);

  // Everything this page shows in one round trip (row level security applies as before: see person_page()).
  const { data: pageData } = await supabase.rpc('person_page', { p_org: club.id, p_person: personId });
  const page = (pageData ?? {}) as Record<string, unknown>;
  const rows = <T,>(key: string) => ({ data: (page[key] ?? []) as T });
  const personResult = { data: (page.person ?? null) as unknown };
  const checksResult = rows<unknown[]>('checks');
  const documentsResult = rows<unknown[]>('documents');
  const applicationsResult = rows<unknown[]>('applications');
  const vacanciesResult = rows<unknown[]>('vacancies');
  const screeningResult = rows<unknown[]>('screenings');
  const zincResult = { data: page.zinc_package ? { package_name: page.zinc_package as string } : null };
  const signaturesResult = rows<unknown[]>('signatures');
  const detailsResult = { data: (page.details ?? null) as unknown };
  const qualificationsResult = rows<unknown[]>('qualifications');
  const exemptionsResult = rows<unknown[]>('exemptions');
  const opensResult = rows<unknown[]>('opens');
  // Template text is only needed when sending one, so it is fetched only then.
  const sendId = param(query.send);
  const { data: bodyRow } = sendId
    ? await supabase.from('document_templates').select('id, body').eq('org_id', club.id).eq('id', sendId).maybeSingle()
    : { data: null };
  const templatesResult = {
    data: ((page.templates ?? []) as { id: string }[]).map((t) =>
      ({ ...t, body: t.id === (bodyRow as { id: string } | null)?.id ? (bodyRow as { body: string }).body : '' })),
  };

  const person = personResult.data as Person | null;
  if (!person) notFound();
  // Returned references, for the vault. HR only: nobody else is shown the vault.
  const applicationIds = ((applicationsResult.data ?? []) as { id: string }[]).map((a) => a.id);
  const { data: referenceRows } = isHr(role) && applicationIds.length
    ? await supabase.from('referee_requests').select('id, referee_name, referee_org, status, received_at')
        .eq('org_id', club.id).in('application_id', applicationIds).not('response', 'is', null).order('received_at', { ascending: false })
    : { data: null };
  const vaultReferences = (referenceRows ?? []) as { id: string; referee_name: string; referee_org: string | null; status: ReferenceStatus; received_at: string | null }[];
  const checks = (checksResult.data ?? []) as Check[];
  const documents = (documentsResult.data ?? []) as DocumentRecord[];
  const applications = (applicationsResult.data ?? []) as unknown as (Application & { vacancies: { title: string } | null })[];
  const vacancies = (vacanciesResult.data ?? []) as Pick<Vacancy, 'id' | 'title'>[];
  const screenings = (screeningResult.data ?? []) as ScreeningRow[];
  const zincPackage = (zincResult.data as { package_name: string | null } | null)?.package_name ?? null;
  type RequestRow = Pick<SignatureRequest, 'id' | 'title' | 'version' | 'status' | 'sent_at'>;
  type TemplateRow = Pick<DocumentTemplate, 'id' | 'title' | 'kind' | 'body' | 'version'>;
  const signatures = (signaturesResult.data ?? []) as RequestRow[];
  const templates = (templatesResult.data ?? []) as TemplateRow[];
  const chosenTemplate = templates.find((t) => t.id === param(query.send));
  const base = `/${club.slug}/people/${person.id}`;
  // Staff observations (HR and the owner only; row level security returns nothing to anyone else).
  const { count: observationCount } = hr && person.status === 'active'
    ? await supabase.from('staff_observations').select('id', { count: 'exact', head: true }).eq('org_id', club.id).eq('person_id', person.id)
    : { count: 0 };
  const tabKeys = ['overview', 'checks', 'training', 'documents', 'recruitment'] as const;
  const tab = tabKeys.find((key) => key === param(query.tab)) ?? 'overview';
  const details = detailsResult.data as PersonDetails | null;
  const qualifications = (qualificationsResult.data ?? []) as Qualification[];
  const exemptions = (exemptionsResult.data ?? []) as PassportExemption[];
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const passportItems = staffPassport(person, checks, qualifications, today, exemptions.map((e) => e.item));
  // Onside ID: same rule as the ID card and school check (app.is_cleared()).
  const onsideId = {
    name: `${person.first_name} ${person.last_name}`,
    href: person.status === 'applicant' ? undefined : `${base}/id`,
    photoSrc: person.photo_path ? `${base}/photo?v=${person.photo_path.split('/').pop()}` : null,
    cleared: person.status === 'active'
      && (['identity', 'right_to_work', 'dbs'] as const).every((type) => checks.some((c) => c.type === type && c.status === 'verified')),
  };
  // The vault: ID, right-to-work, DBS and screening documents (HR only, and a recent authenticator code to open).
  const vaultDocs = documents.filter((d) => restrictedDocuments.has(d.kind));
  const otherDocs = documents.filter((d) => !restrictedDocuments.has(d.kind));
  const vaultUntil = vaultOpenUntil(mfaAt);
  const opens = (opensResult.data ?? []) as { document_id: string; opened_at: string }[];
  const openedSummary = (id: string) => {
    const mine = opens.filter((o) => o.document_id === id);
    return mine.length ? `Opened ${mine.length} time${mine.length === 1 ? '' : 's'} · last ${formatDate(mine[0]?.opened_at)}` : 'Not opened yet';
  };
  // Before they start (new starters): one page of checks, training and documents.
  const openApplication = applications.find((a) => a.outcome === 'active');
  const { data: blockerRows } = person.status === 'applicant' && openApplication
    ? await supabase.rpc('start_blockers', { p_application: openApplication.id })
    : { data: null };
  const blockers = blockerRows === null ? null : (blockerRows as string[]);
  const blocked = (word: RegExp) => (blockers ?? []).some((b) => word.test(b));
  const START_CHECKS = ['identity', 'right_to_work', 'dbs', 'barred_list'] as const;
  const startChecks: StartLine[] = START_CHECKS.map((type) => {
    const check = checks.find((c) => c.type === type);
    const verified = check?.status === 'verified';
    return {
      label: checkTypeLabels[type],
      state: verified ? 'done' : 'todo',
      detail: verified
        ? [`Verified ${formatDate(check?.checked_on)}`, check?.method, check?.reference && `Ref ${check.reference}`].filter(Boolean).join(' · ')
        : check?.status === 'requested' ? 'Requested, not verified yet' : 'Not verified yet',
    };
  });
  const passportLine = (key: string) => passportItems.find((item) => item.key === key);
  const trainingDetail = (key: string) => {
    const item = passportLine(key);
    if (!item) return 'Not recorded';
    if (item.state === 'valid') return item.date ? `In date until ${formatDate(item.date)}` : 'In place, no expiry';
    if (item.state === 'expired') return `Expired ${formatDate(item.date)}`;
    return item.state === 'not_required' ? 'Not required' : 'Not gained yet';
  };
  const startTraining: StartLine[] = [
    { label: 'KCSIE', state: blockers ? (blocked(/kcsie/i) ? 'todo' : 'done') : passportLine('safeguarding')?.ok ? 'done' : 'todo',
      detail: blocked(/kcsie/i) ? 'Needs completing in the last 12 months' : trainingDetail('safeguarding') },
    { label: 'Allergies and anaphylaxis', state: blockers ? (blocked(/allerg/i) ? 'todo' : 'done') : passportLine('allergy')?.ok ? 'done' : 'todo',
      detail: blocked(/allerg/i) ? 'Needs to be in date' : trainingDetail('allergy') },
    { label: 'Paediatric first aid',
      state: passportLine('first_aid')?.state === 'not_required' ? 'off' : passportLine('first_aid')?.ok ? 'done' : 'warn',
      detail: trainingDetail('first_aid') },
  ];
  const policyTemplates = templates.filter((t) => t.kind === 'policy');
  const documentDetail = { missing: 'Awaiting document', ready: 'Ready to send', sent: 'Waiting for signature', countersign: 'Needs HR countersignature', signed: 'Signed' } as const;
  const contractSigned = signatures.some((r) => /contract/i.test(r.title) && r.status === 'completed');
  const contractSent = signatures.some((r) => /contract/i.test(r.title) && (r.status === 'awaiting_employee' || r.status === 'awaiting_employer'));
  // A Training Agreement only appears once one has been sent (it is for funded courses, not every starter).
  const trainingAgreements = signatures.filter((r) => isTrainingAgreement(r.title) && r.status !== 'voided' && r.status !== 'declined');
  const trainingDone = trainingAgreements.some((r) => r.status === 'completed');
  const startDocuments: StartLine[] = [
    { label: 'Employment contract', state: contractSigned ? 'done' : 'open',
      detail: contractSigned ? 'Signed' : contractSent ? 'Waiting for signature' : 'Not sent yet' },
    ...STARTER_POLICIES.map((name): StartLine => {
      const state = policyState(name, Boolean(findPolicy(name, policyTemplates)), signatures);
      return { label: name, state: state === 'signed' ? 'done' : 'open', detail: documentDetail[state] };
    }),
    ...(trainingAgreements.length > 0
      ? [{ label: 'Training Agreement', state: trainingDone ? 'done' : 'open', detail: trainingDone ? 'Signed' : 'Waiting for signature' } satisfies StartLine]
      : []),
  ];
  // The checks tab shows the four start checks and anything in motion; the rest sit behind a link.
  const showAllChecks = param(query.all) === '1';
  const shownChecks = showAllChecks
    ? checks
    : checks.filter((c) => (START_CHECKS as readonly string[]).includes(c.type)
        || c.type === 'references' || c.type === 'safeguarding_training'   // the owner wants these always in view
        || c.status === 'needs_action' || c.status === 'requested');
  const tuckedChecks = checks.length - shownChecks.length;
  const checksOpen = checks.filter((c) => c.status !== 'verified' && c.status !== 'not_required').length;
  const tabs: { key: (typeof tabKeys)[number]; label: string; count?: number; alert?: boolean }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'checks', label: 'Checks', count: checksOpen, alert: checks.some((c) => c.status === 'needs_action') },
    { key: 'training', label: 'Training', count: qualifications.length },
    { key: 'documents', label: 'Documents', count: documents.length + signatures.length + vaultReferences.length },
    { key: 'recruitment', label: 'Recruitment', count: applications.length },
  ];
  const hiddenIds = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="person_id" value={person.id} />
      <input type="hidden" name="tab" value={tab} />
    </>
  );

  // Recruiters can move a check along; only HR can verify or waive one.
  const statusOptions: CheckStatus[] = hr
    ? ['pending', 'requested', 'needs_action', 'verified', 'not_required']
    : ['pending', 'requested', 'needs_action'];

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={`/${club.slug}/people`}>All people</BackLink>
      <PageHeading
        eyebrow={personStatusLabels[person.status]}
        title={`${person.first_name} ${person.last_name}`}
        description={[person.job_title ?? (person.work_area && workAreaLabels[person.work_area]), person.setting].filter(Boolean).join(' · ')}
      >
        {tab !== 'overview' && <PassportIcons items={passportItems} />}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {person.status === 'applicant' && applications.length === 0 && (
        <div className="callout invite-callout">
          <div>
            <strong>{person.first_name} hasn’t been invited to apply yet</strong>
            <p>{person.email
              ? `One tap starts their recruitment and emails the application form to ${person.email}.`
              : 'Add their email address under Edit details, then invite them.'}</p>
          </div>
          {person.email && (
            <form action={invitePerson}>
              {hiddenIds}
              <SubmitButton className="button accent" pendingText="Sending…">Invite to apply</SubmitButton>
            </form>
          )}
        </div>
      )}

      <nav className="tabs" aria-label="Sections of this record">
        {tabs.map((t) => (
          <Link key={t.key} className="tab" href={t.key === 'overview' ? base : `${base}?tab=${t.key}`} aria-current={tab === t.key ? 'page' : undefined}><LinkPending />
            {t.label}
            {t.count !== undefined && <span className={`tab-count ${t.alert ? 'is-alert' : ''}`}>{t.count}</span>}
          </Link>
        ))}
      </nav>

      {tab === 'overview' && (
        <>
      {person.status === 'applicant' ? (
        <StartFile
          firstName={person.first_name}
          blockers={blockers}
          hasApplication={Boolean(openApplication)}
          checks={startChecks}
          training={startTraining}
          documents={startDocuments}
          base={base}
          zinc={hr && zincPackage ? (() => {
            const latest = screenings.find((r) => r.status !== 'cancelled') ?? null;
            const state = latest ? describeScreening(latest) : null;
            return {
              club: club.slug,
              personId: person.id,
              screeningId: latest?.id ?? null,
              canRefresh: Boolean(latest?.provider_request_id),
              label: state?.label ?? null,
              tone: state?.tone ?? 'neutral',
              checks: latest?.checks ?? [],
              reportUrl: latest?.report_url ?? null,
            };
          })() : undefined}
        />
      ) : (
        <StaffPassport items={passportItems} onsideId={onsideId} />
      )}
      {hr && (
        <Link className="vault-link" href={`${base}?tab=documents`}>
          <Lock size={15} aria-hidden="true" />
          <strong>Secure documents</strong>
          <span>{vaultDocs.length + vaultReferences.length} kept · ID, DBS, Zinc evidence, references</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      )}
      {operations && person.status === 'active' && (
        <Link className="vault-link" href={`${base}/rota`}>
          <CalendarRange size={15} aria-hidden="true" />
          <strong>Rota</strong>
          <span>Their next two weeks, as the cards {person.first_name} sees</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      )}
      {hr && person.status === 'active' && (
        <Link className="vault-link" href={`${base}/observations`}>
          <ClipboardCheck size={15} aria-hidden="true" />
          <strong>Observations</strong>
          <span>{observationCount ? `${observationCount} so far` : 'None yet'} · shared with {person.first_name} as a two-way exercise</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      )}
      {hr && (
        <details className="inline-edit passport-manage">
          <summary>Training not required for {person.first_name}?</summary>
          <div className="form">
            {exemptions.map((e) => (
              <form className="button-row" action={setPassportExemption} key={e.id}>
                {hiddenIds}
                <input type="hidden" name="item" value={e.item} />
                <input type="hidden" name="required" value="yes" />
                <span className="small">
                  <strong>{trainingLabels[e.item] ?? e.item}</strong> not required: {e.reason}
                </span>
                <button className="button secondary small" type="submit">Require again</button>
              </form>
            ))}
            <form className="form" action={setPassportExemption}>
              {hiddenIds}
              <div className="form-row">
                <Field label="Training">
                  <select name="item" required defaultValue="">
                    <option value="" disabled>Choose…</option>
                    {TRAINING_ITEMS.filter((item) => !exemptions.some((e) => e.item === item)).map((item) => (
                      <option key={item} value={item}>{trainingLabels[item]}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Why it isn’t required" hint="e.g. Office based, never works with children">
                  <input name="reason" minLength={5} maxLength={300} required />
                </Field>
              </div>
              <button className="button secondary small" type="submit">Mark not required</button>
              <p className="small muted">ID, right to work and DBS are always required.</p>
            </form>
          </div>
        </details>
      )}
          <div className="grid-even">
          <Panel title="Details">
            <div className="panel-body">
              <div className="staff-photo-row">
                {person.photo_path ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="staff-photo" src={`${base}/photo?v=${person.photo_path.split('/').pop()}`}
                    alt={`Photo of ${person.first_name}`} width={96} height={120} />
                ) : (
                  <span className="staff-photo is-empty" aria-hidden="true"><Camera size={26} /></span>
                )}
                <div>
                  <strong>OnsideID photo</strong>
                  <small>Shown on {person.first_name}’s staff ID and to schools that check it.</small>
                  {hr && (
                    <details className="inline-edit">
                      <summary>{person.photo_path ? 'Change photo' : 'Add photo'}</summary>
                      <form className="form" action={uploadStaffPhoto}>
                        {hiddenIds}
                        <Field label="Photo" hint="A clear, recent head-and-shoulders photo. JPEG or PNG, under 5 MB.">
                          <input type="file" name="file" accept="image/jpeg,image/png" required />
                        </Field>
                        <button className="button accent small" type="submit">Save photo</button>
                      </form>
                      {person.photo_path && (
                        <form action={removeStaffPhoto}>
                          {hiddenIds}
                          <button className="button secondary small" type="submit">Remove photo</button>
                        </form>
                      )}
                    </details>
                  )}
                </div>
              </div>
              <dl className="facts facts-person">
                <dt>Email</dt><dd>{person.email ? <EmailLink email={person.email} /> : '—'}</dd>
                <dt>Phone</dt><dd>{person.phone ? <a className="no-break" href={`tel:${person.phone.replace(/[^+\d]/g, '')}`}>{person.phone}</a> : '—'}</dd>
                <dt>Start date</dt><dd>{formatDate(person.start_date)}</dd>
              </dl>
              <details className="inline-edit">
                <summary>Edit details</summary>
                <form className="form" action={updatePerson}>
                  {hiddenIds}
                  <PersonFields person={person} />
                  <Field label="Status">
                    <select name="status" defaultValue={person.status}>
                      {Object.entries(personStatusLabels).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </Field>
                  <button className="button accent small" type="submit">Save details</button>
                </form>
              </details>
            </div>
          </Panel>
          {hr && (
            <Panel title="Personal details" description="HR managers and owners only.">
              <div className="panel-body">
                <dl className="facts facts-person">
                  <dt>Date of birth</dt><dd>{formatDate(details?.date_of_birth ?? null)}</dd>
                  <dt>Home address</dt><dd>{details?.home_address ?? '—'}</dd>
                  <dt>Emergency contact</dt><dd>{details?.emergency_contact ?? '—'}</dd>
                  <dt>Contract</dt><dd>{details?.contract_type ?? '—'}</dd>
                  <dt>Working pattern</dt><dd>{details?.working_pattern ?? '—'}</dd>
                </dl>
                <details className="inline-edit">
                  <summary>Edit personal details</summary>
                  <form className="form" action={savePersonDetails}>
                    {hiddenIds}
                    <Field label="Date of birth">
                      <input name="date_of_birth" type="date" defaultValue={details?.date_of_birth ?? ''} />
                    </Field>
                    <Field label="Home address">
                      <textarea name="home_address" defaultValue={details?.home_address ?? ''} maxLength={300} />
                    </Field>
                    <Field label="Emergency contact" hint="Name, relationship and phone number">
                      <input name="emergency_contact" defaultValue={details?.emergency_contact ?? ''} maxLength={200} />
                    </Field>
                    <div className="form-row">
                      <Field label="Contract type"><input name="contract_type" defaultValue={details?.contract_type ?? ''} maxLength={80} /></Field>
                      <Field label="Working pattern"><input name="working_pattern" defaultValue={details?.working_pattern ?? ''} maxLength={80} /></Field>
                    </div>
                    <button className="button accent small" type="submit">Save personal details</button>
                  </form>
                </details>
              </div>
            </Panel>
          )}

          </div>
        </>
      )}

      {tab === 'checks' && (
        <div className="grid-sidebar">
          <div>
          <Panel
            title="Safer-recruitment checks"
            description={hr ? 'You can verify checks.' : 'An HR manager or owner verifies checks.'}
          >
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Check</th>
                    <th>Status</th>
                    <th>Checked</th>
                    <th>Review by</th>
                  </tr>
                </thead>
                <tbody>
                  {shownChecks.map((check) => {
                    const locked = !hr && (check.status === 'verified' || check.status === 'not_required');
                    return (
                      <tr key={check.id}>
                        <td>
                          {checkTypeLabels[check.type]}
                          {mandatoryChecks.has(check.type) && <small>Always required</small>}
                          {check.method && <small>{check.method}</small>}
                          {check.reference && <small>Ref: {check.reference}</small>}
                          {locked ? (
                            <small><Lock size={12} aria-hidden="true" /> Only HR can change this</small>
                          ) : (
                            <details className="inline-edit">
                              <summary>Update</summary>
                              <form className="form" action={updateCheck}>
                                {hiddenIds}
                                <input type="hidden" name="check_id" value={check.id} />
                                <div className="form-row">
                                  <Field label="Status">
                                    <select name="status" defaultValue={check.status}>
                                      {statusOptions
                                        .filter((s) => s !== 'not_required' || !mandatoryChecks.has(check.type))
                                        .map((s) => (
                                          <option key={s} value={s}>{checkStatusLabels[s]}</option>
                                        ))}
                                    </select>
                                  </Field>
                                  <Field label="Date checked">
                                    <input name="checked_on" type="date" defaultValue={check.checked_on ?? ''} />
                                  </Field>
                                </div>
                                <div className="form-row">
                                  <Field label="Evidence seen" hint="e.g. Passport seen in person. Shown on the central record.">
                                    <input name="method" defaultValue={check.method ?? ''} maxLength={200} />
                                  </Field>
                                  <Field label="Reference" hint="e.g. DBS certificate number">
                                    <input name="reference" defaultValue={check.reference ?? ''} maxLength={120} />
                                  </Field>
                                </div>
                                <Field label="Review by">
                                  <input name="review_on" type="date" defaultValue={check.review_on ?? ''} />
                                </Field>
                                <Field label="Notes" hint="Needed if you mark a check not required. Don’t record medical or criminal details here.">
                                  <textarea name="notes" defaultValue={check.notes ?? ''} maxLength={2000} />
                                </Field>
                                <div className="button-row">
                                  <button className="button accent small" type="submit">Save check</button>
                                </div>
                              </form>
                            </details>
                          )}
                        </td>
                        <td><Pill tone={checkTone(check.status)}>{checkStatusLabels[check.status]}</Pill></td>
                        <td>{formatDate(check.checked_on)}</td>
                        <td>{formatDate(check.review_on)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {(tuckedChecks > 0 || showAllChecks) && (
              <p className="panel-body small">
                {showAllChecks
                  ? <Link href={`${base}?tab=checks`}>Show only the start checks</Link>
                  : <Link href={`${base}?tab=checks&all=1`}>Show the other {tuckedChecks} checks (history, qualifications, overseas and more)</Link>}
              </p>
            )}
          </Panel>
          </div>
          <div>
          {hr && (
            <BackgroundChecks
              clubSlug={club.slug}
              personId={person.id}
              personName={person.first_name}
              personEmail={person.email}
              packageName={zincPackage}
              requests={screenings}
              dbsAlreadyVerified={checks.some((c) => c.type === 'dbs' && c.status === 'verified')}
              rightToWorkAlreadyVerified={checks.some((c) => c.type === 'right_to_work' && c.status === 'verified')}
              identityAlreadyVerified={checks.some((c) => c.type === 'identity' && c.status === 'verified')}
              savedReports={documents.filter((d) => d.kind === 'screening_report')}
            />
          )}
          </div>
        </div>
      )}

      {tab === 'training' && (
        <>
          <Panel title="Qualifications" description={`${qualifications.length} recorded`}>
            {qualifications.length > 0 && (
              <table className="table">
                <tbody>
                  {qualifications.map((q) => (
                    <tr key={q.id}>
                      <td>
                        {q.title}
                        <small>
                          {[q.category, q.level, q.provider].filter(Boolean).join(' · ')}
                          {q.completed_on && ` · completed ${formatDate(q.completed_on)}`}
                        </small>
                      </td>
                      <td>
                        {q.no_expiry ? (
                          <Pill tone="good">No expiry</Pill>
                        ) : q.expires_on ? (
                          <Pill tone={q.expires_on < today ? 'bad' : q.expires_on <= soon ? 'warn' : 'good'}>
                            {q.expires_on < today ? 'Expired' : 'Expires'} {formatDate(q.expires_on)}
                          </Pill>
                        ) : null}
                        <details className="inline-edit">
                          <summary>Edit</summary>
                          <form className="form qualification-form" action={saveQualification}>
                            {hiddenIds}
                            <input type="hidden" name="qualification_id" value={q.id} />
                            <QualificationFields qualification={q} />
                            <button className="button accent small" type="submit">Save</button>
                          </form>
                          <form className="spaced-top" action={deleteQualification}>
                            {hiddenIds}
                            <input type="hidden" name="qualification_id" value={q.id} />
                            <button className="button secondary small" type="submit">Remove</button>
                          </form>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <details className="inline-edit panel-body" open={qualifications.length === 0}>
              <summary>Add a qualification</summary>
              <form className="form qualification-form" action={saveQualification}>
                {hiddenIds}
                <QualificationFields />
                <button className="button accent small" type="submit">Add qualification</button>
              </form>
            </details>
          </Panel>
        </>
      )}

      {tab === 'documents' && (
        <>
          {hr && (
            <section className={`panel vault ${vaultUntil ? 'is-open' : 'is-locked'}`} aria-label="Vault">
              <div className="panel-head">
                <div className="vault-title">
                  <span className="vault-lock">
                    {vaultUntil ? <LockOpen size={20} aria-hidden="true" /> : <Lock size={20} aria-hidden="true" />}
                  </span>
                  <div>
                    <h2>Secure documents</h2>
                    <p>ID, right to work, DBS, Zinc evidence and references. HR only, with your code; every opening is recorded.</p>
                  </div>
                </div>
                {vaultUntil ? (
                  <span className="pill good">
                    Unlocked until {new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }).format(vaultUntil)}
                  </span>
                ) : (
                  <a className="button accent small" href={vaultUnlockPath(`${base}?tab=documents`)}>
                    <KeyRound size={14} aria-hidden="true" /> Unlock with your code
                  </a>
                )}
              </div>
              {vaultDocs.length + vaultReferences.length === 0 ? (
                <p className="empty">Nothing here yet. Zinc evidence, references and uploaded ID, right-to-work and DBS documents are kept here.</p>
              ) : (
                <table className="table">
                  <tbody>
                    {vaultReferences.map((ref) => (
                      <tr key={ref.id}>
                        <td>
                          <a href={`${base}/references/${ref.id}`}>
                            {vaultUntil ? <FileText size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />} Reference from {ref.referee_name}
                          </a>
                          <small>
                            Reference{ref.referee_org ? ` · ${ref.referee_org}` : ''} · {referenceStatusLabels[ref.status]} · {formatDate(ref.received_at)} · {openedSummary(ref.id)}
                          </small>
                        </td>
                        <td />
                      </tr>
                    ))}
                    {vaultDocs.map((doc) => (
                      <tr key={doc.id}>
                        <td>
                          <a href={`${base}/documents/${doc.id}`}>
                            {vaultUntil ? <FileText size={14} aria-hidden="true" /> : <Lock size={14} aria-hidden="true" />} {doc.file_name}
                          </a>
                          <small>
                            {documentKindLabels[doc.kind]} · {formatDate(doc.uploaded_at)} · {openedSummary(doc.id)}
                          </small>
                        </td>
                        <td>
                          {vaultUntil && (
                            <form action={deleteDocument}>
                              {hiddenIds}
                              <input type="hidden" name="document_id" value={doc.id} />
                              <button className="button secondary small" type="submit">Delete</button>
                            </form>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
          <Panel
            title="Documents"
            description={hr ? undefined : 'ID, right-to-work and DBS documents are kept in the HR vault.'}
          >
            {otherDocs.length === 0 ? (
              <p className="empty">No other documents yet.</p>
            ) : (
              <table className="table">
                <tbody>
                  {otherDocs.map((doc) => (
                    <tr key={doc.id}>
                      <td>
                        <a href={`${base}/documents/${doc.id}`}>
                          <FileText size={14} aria-hidden="true" /> {doc.file_name}
                        </a>
                        <small>
                          {documentKindLabels[doc.kind]} · {Math.ceil(doc.size_bytes / 1024)} KB · {formatDate(doc.uploaded_at)}
                          {hr && ` · ${openedSummary(doc.id)}`}
                        </small>
                      </td>
                      <td>
                        {hr && (
                          <form action={deleteDocument}>
                            {hiddenIds}
                            <input type="hidden" name="document_id" value={doc.id} />
                            <button className="button secondary small" type="submit">Delete</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form className="form panel-body" action={uploadDocument}>
              {hiddenIds}
              <div className="form-row">
                <Field label="Kind of document">
                  <select name="kind" required defaultValue="">
                    <option value="" disabled>Choose…</option>
                    {Object.entries(documentKindLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                        {restrictedDocuments.has(value as DocumentRecord['kind']) ? ' (goes in the vault)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="File" hint="PDF, JPEG, PNG or HEIC, up to 10 MB">
                  <input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.heic,application/pdf,image/*" required />
                </Field>
              </div>
              <div className="button-row">
                <button className="button secondary small" type="submit">
                  <Upload size={14} aria-hidden="true" /> Upload
                </button>
              </div>
            </form>
          </Panel>
          {hr && (
            <AgreementsPanel
              clubSlug={club.slug}
              personId={person.id}
              requests={signatures}
              templates={templates}
              chosen={chosenTemplate}
              applications={applications
                .filter((a) => a.outcome === 'active' || a.outcome === 'hired')
                .map((a) => ({ id: a.id, label: `${a.vacancies?.title ?? 'General application'} (${formatDate(a.created_at)})` }))}
            />
          )}

        </>
      )}

      {tab === 'recruitment' && (
        <>
          <Panel title="Recruitment">
            {applications.length > 0 && (
              <table className="table">
                <tbody>
                  {applications.map((app) => (
                    <tr key={app.id}>
                      <td>
                        <Link href={`/${club.slug}/recruitment/${app.id}`}>
                          {app.vacancies?.title ?? 'General application'}
                        </Link>
                        <small>{stageLabels[app.stage]}</small>
                      </td>
                      <td>
                        <Pill tone={app.start_approved_at ? 'good' : 'info'}>
                          {app.start_approved_at ? 'Cleared to start' : outcomeLabels[app.outcome]}
                        </Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form className="form panel-body" action={startApplication}>
              {hiddenIds}
              {vacancies.length > 0 && (
                <Field label="Vacancy">
                  <select name="vacancy_id" defaultValue="">
                    <option value="">General application</option>
                    {vacancies.map((v) => (
                      <option key={v.id} value={v.id}>{v.title}</option>
                    ))}
                  </select>
                </Field>
              )}
              <button className="button accent small" type="submit">Start recruitment</button>
            </form>
          </Panel>
        </>
      )}
    </HubShell>
  );
}

const trainingLabels: Record<string, string> = {
  safeguarding: 'Safeguarding (KCSIE)',
  first_aid: 'Paediatric first aid',
  allergy: 'Allergies & anaphylaxis',
  food_hygiene: 'Food hygiene',
};

/** Fields for adding or editing a qualification. The expiry date only shows for categories that expire (CSS). */
function QualificationFields({ qualification: q }: { qualification?: Qualification }) {
  const known = QUALIFICATION_CATEGORIES.some((c) => c.name === q?.category);
  return (
    <>
      <Field label="Title" hint="For the passport: KCSIE, Paediatric first aid, Allergy and anaphylaxis, Food hygiene">
        <input name="title" defaultValue={q?.title} maxLength={200} required />
      </Field>
      <div className="form-row">
        <Field label="Category">
          <select name="category" defaultValue={q?.category ?? ''}>
            <option value="">Choose…</option>
            {q?.category && !known && (
              <option value={q.category} className={categoryExpires(q.category) ? 'expires' : undefined}>{q.category}</option>
            )}
            {QUALIFICATION_CATEGORIES.map((c) => (
              <option key={c.name} value={c.name} className={c.expires ? 'expires' : undefined}>{c.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Level"><input name="level" defaultValue={q?.level ?? ''} maxLength={60} /></Field>
      </div>
      <Field label="Provider"><input name="provider" defaultValue={q?.provider ?? ''} maxLength={120} /></Field>
      <div className="form-row">
        <Field label="Completed"><input name="completed_on" type="date" defaultValue={q?.completed_on ?? ''} /></Field>
        <div className="expiry-field">
          <Field label="Expires"><input name="expires_on" type="date" defaultValue={q?.expires_on ?? ''} /></Field>
        </div>
      </div>
      <p className="small muted no-expiry-note">This category doesn’t expire.</p>
      <Field label="Certificate reference"><input name="reference" defaultValue={q?.reference ?? ''} maxLength={120} /></Field>
    </>
  );
}

/** An email address that never splits mid-way: if it can't fit, it breaks only after the @. */
function EmailLink({ email }: { email: string }) {
  const at = email.lastIndexOf('@');
  if (at < 1) return <a className="no-break" href={`mailto:${email}`}>{email}</a>;
  return (
    <a href={`mailto:${email}`}>
      <span className="no-break">{email.slice(0, at + 1)}</span>
      <wbr />
      <span className="no-break">{email.slice(at + 1)}</span>
    </a>
  );
}
