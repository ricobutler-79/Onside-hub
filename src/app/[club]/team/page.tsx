import Link from 'next/link';
import { LinkPending } from '@/components/link-pending';
import { Activity, ChevronDown, Crown, KeyRound, Mail, PoundSterling, Search, Send, ShieldCheck, User, UserPlus } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { requireMember } from '@/lib/auth';
import { formatDate, roleLabels } from '@/lib/labels';
import type { Role } from '@/lib/types';
import { getZincCredentials, listPackages, type ZincPackage } from '@/lib/zinc';
import { env } from '@/lib/env';
import {
  changeRole,
  chooseZincPackage,
  connectZinc,
  disconnectZinc,
  inviteMember,
  removeMember,
  resendInvite,
  resetTwoStep,
  setAccess,
  setTrainingContact,
} from './actions';

export const metadata = { title: 'Team & access' };

type Member = { user_id: string; email: string; role: Role; can_finance: boolean; can_operations: boolean; added_at: string };

const roleHelp: Record<Role, string> = {
  owner: 'Everything, including team and access.',
  hr_manager: 'Everything a recruiter can do, plus: verifies checks, sees identity documents and safeguarding records, approves starts.',
  recruiter: 'Manages applicants, references and recruitment steps. Can’t verify checks or see identity documents.',
  staff: 'Can see their own record only.',
};

const roleIcon: Record<Role, typeof User> = { owner: Crown, hr_manager: ShieldCheck, recruiter: Search, staff: User };

// Shown as cards on the invitation, lightest access first.
const inviteRoles = [
  { value: 'staff', icon: User, text: 'Their own record only. Add Finance or Operations below if that’s all they need.' },
  { value: 'recruiter', icon: Search, text: 'Applicants, references and recruitment steps. No identity documents.' },
  { value: 'hr_manager', icon: ShieldCheck, text: 'Everything a recruiter can do, plus verifying checks, identity documents and approving starts.' },
  { value: 'owner', icon: Crown, text: 'Everything HR can do, plus finance, operations and who has access.' },
] as const satisfies readonly { value: Role; icon: typeof User; text: string }[];

const TABS = [
  { key: 'team', label: 'Team' },
  { key: 'invite', label: 'Invite someone' },
  { key: 'checks', label: 'Background checks' },
  { key: 'training', label: 'Training contact' },
  { key: 'roles', label: 'What each role can do' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export default async function TeamPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, userId, finance, operations } = await requireMember(slug, ['owner']);

  // Both lookups at once rather than one after the other.
  const [{ data }, { data: waitingRows }, { data: zincRow }, { data: orgRow }] = await Promise.all([
    supabase.rpc('team_members', { p_org: club.id }),
    // Invited, never signed in: they get a "send a new invitation" button.
    supabase.rpc('team_not_signed_in', { p_org: club.id }),
    supabase.from('zinc_connections').select('package_id, package_name, connected_at').eq('org_id', club.id).maybeSingle(),
    supabase.from('organisations').select('training_contact_name, training_contact_email').eq('id', club.id).maybeSingle(),
  ]);
  const waiting = new Set((waitingRows ?? []) as string[]);
  const trainingContact = orgRow as { training_contact_name: string | null; training_contact_email: string | null } | null;
  // Most access first, then by email, so the people who can see the most are at the top.
  const order: Role[] = ['owner', 'hr_manager', 'recruiter', 'staff'];
  const members = ((data ?? []) as Member[]).sort(
    (a, b) => order.indexOf(a.role) - order.indexOf(b.role) || a.email.localeCompare(b.email));
  const zinc = zincRow as { package_id: string | null; package_name: string | null; connected_at: string } | null;
  let packages: ZincPackage[] = [];
  let packageError: string | null = null;
  const requestedTab = param(query.tab) as Tab | undefined;
  const tab: Tab = TABS.some((t) => t.key === requestedTab) ? requestedTab! : 'team';
  // Zinc's package list is only needed on the background checks tab.
  if (zinc && tab === 'checks') {
    try {
      const credentials = await getZincCredentials(club.id);
      packages = credentials ? await listPackages(credentials.apiKey) : [];
    } catch {
      packageError = 'Couldn’t load packages from Zinc. Check the API key is still valid.';
    }
  }
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="tab" value={tab} />
    </>
  );
  const withFinance = members.filter((m) => m.role === 'owner' || m.can_finance).length;
  const withOperations = members.filter((m) => m.role === 'owner' || m.can_operations).length;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="team" root>
      <PageHeading
        tone="neutral"
        eyebrow="Settings"
        title="Team & access"
        description="Owner, HR and recruiters sign in with a password and an authenticator app. Everyone else signs in with a one-time code sent to their email."
      />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="summary-tiles four">
        <div className="summary-tile is-ready">
          <span>Team members</span>
          <strong>{members.length}</strong>
        </div>
        <div className="summary-tile">
          <span>With finance access</span>
          <strong>{withFinance}</strong>
        </div>
        <div className="summary-tile">
          <span>With operations access</span>
          <strong>{withOperations}</strong>
        </div>
        <Link className={`summary-tile ${zinc ? 'is-good' : 'is-warn'}`} href="?tab=checks">
          <span>Zinc background checks</span>
          <strong>{zinc ? 'Connected' : 'Not connected'}</strong>
        </Link>
      </div>

      <nav className="tabs" aria-label="Team and access sections">
        {TABS.map((t) => (
          <Link key={t.key} className="tab" href={t.key === 'team' ? '?' : `?tab=${t.key}`} aria-current={t.key === tab ? 'page' : undefined}><LinkPending />
            {t.label}
            {t.key === 'team' && <span className="tab-count">{members.length}</span>}
          </Link>
        ))}
      </nav>

      {tab === 'team' && (
        <section className="tm" aria-label="Team members">
          <header className="tm-head">
            <h2>{members.length} team member{members.length === 1 ? '' : 's'}</h2>
            <Link className="button accent small" href="?tab=invite"><UserPlus size={15} aria-hidden="true" /> Invite someone</Link>
          </header>
          <ul className="tm-list">
            {members.map((m) => {
              const admin = m.role !== 'staff';
              const RoleIcon = roleIcon[m.role];
              const name = m.email.split('@')[0] ?? m.email;
              return (
                <li key={m.user_id} className={`tm-row is-${m.role}`}>
                  <span className="avatar" aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>
                  <div className="tm-who">
                    <strong>{m.email}{m.user_id === userId && <Pill>You</Pill>}</strong>
                    <small>
                      {admin
                        ? <><KeyRound size={12} aria-hidden="true" /> Password and authenticator</>
                        : <><Mail size={12} aria-hidden="true" /> Emailed sign-in code</>}
                      <span> · added {formatDate(m.added_at)}</span>
                    </small>
                    {waiting.has(m.user_id) && m.user_id !== userId && (
                      <form className="tm-invite" action={resendInvite}>
                        {hidden}
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <Pill tone="warn">Not signed in yet</Pill>
                        <SubmitButton className="button secondary small" pendingText="Sending…"><Send size={13} aria-hidden="true" /> Send a new invitation</SubmitButton>
                      </form>
                    )}
                  </div>
                  <span className="tm-role"><RoleIcon size={14} aria-hidden="true" /> {roleLabels[m.role]}</span>
                  <div className="tm-access">
                    {m.role === 'owner' ? (
                      <span className="tm-all">Finance and operations included</span>
                    ) : (
                      (['finance', 'operations'] as const).map((area) => {
                        const allowed = area === 'finance' ? m.can_finance : m.can_operations;
                        return (
                          <form key={area} action={setAccess}>
                            {hidden}
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <input type="hidden" name="area" value={area} />
                            <input type="hidden" name="allowed" value={allowed ? 'false' : 'true'} />
                            <button className={`tm-switch t-${area === 'finance' ? 'finance' : 'pulse'}`} type="submit" aria-pressed={allowed}
                              title={area === 'finance' ? 'Franchises, profit share and payroll' : 'Pulse and the rota'}>
                              <span className="tm-knob" aria-hidden="true" />
                              {area === 'finance' ? 'Finance' : 'Operations'}
                              <span className="visually-hidden">: {allowed ? 'on, press to turn off' : 'off, press to turn on'}</span>
                            </button>
                          </form>
                        );
                      })
                    )}
                  </div>
                  <details className="tm-manage">
                    <summary>Manage <ChevronDown size={15} aria-hidden="true" /></summary>
                    <div className="tm-panel">
                      <form className="tm-field" action={changeRole}>
                        {hidden}
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <label htmlFor={`role-${m.user_id}`}>Role</label>
                        <select id={`role-${m.user_id}`} name="role" defaultValue={m.role}>
                          {Object.entries(roleLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                        <SubmitButton className="button secondary small" pendingText="Saving…">Save role</SubmitButton>
                      </form>
                      {m.user_id !== userId && (
                        <div className="tm-danger">
                          <form action={resetTwoStep}>
                            {hidden}
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <SubmitButton className="button secondary small" pendingText="Resetting…"
                              title="Removes their authenticator so they can set up a new one">Reset authenticator</SubmitButton>
                          </form>
                          <form action={removeMember}>
                            {hidden}
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <SubmitButton className="button danger small" pendingText="Removing…">Remove from team</SubmitButton>
                          </form>
                        </div>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {tab === 'invite' && (
        <Panel title="Invite someone" description="They get an email to get started. Owner, HR and recruiters set a password and an authenticator app; everyone else signs in with an emailed code. You can change any of this later on the team list.">
          <form className="form panel-body" action={inviteMember}>
            {hidden}
            <Field label="Email">
              <input name="email" type="email" maxLength={254} placeholder="name@example.com" required />
            </Field>

            <fieldset className="choice-set">
              <legend>1. Their role with staff records</legend>
              <div className="choice-cards">
                {inviteRoles.map((r) => (
                  <label key={r.value} className="choice-card">
                    <input type="radio" name="role" value={r.value} defaultChecked={r.value === 'staff'} required />
                    <span className="choice-icon"><r.icon size={20} aria-hidden="true" /></span>
                    <strong>{roleLabels[r.value]}</strong>
                    <small>{r.text}</small>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="choice-set">
              <legend>2. Extra areas they can open</legend>
              <div className="choice-cards two">
                <label className="choice-card t-finance">
                  <input type="checkbox" name="can_finance" />
                  <span className="choice-icon"><PoundSterling size={20} aria-hidden="true" /></span>
                  <strong>Finance</strong>
                  <small>Payroll, profit share and franchises.</small>
                </label>
                <label className="choice-card t-pulse">
                  <input type="checkbox" name="can_operations" />
                  <span className="choice-icon"><Activity size={20} aria-hidden="true" /></span>
                  <strong>Operations</strong>
                  <small>Pulse reports and the rota.</small>
                </label>
              </div>
              <p className="small muted">Owners can always open both. For someone who only looks after the money, choose Staff and tick Finance.</p>
            </fieldset>

            <SubmitButton className="button accent" pendingText="Sending the invitation…"><Send size={16} aria-hidden="true" /> Send invitation</SubmitButton>
          </form>
        </Panel>
      )}

      {tab === 'checks' && (
        <Panel
          title="Zinc background checks"
          description={zinc ? `Connected ${formatDate(zinc.connected_at)}` : 'Send DBS, right to work and other checks through Zinc.'}
        >
          <div className="panel-body form">
            {!zinc ? (
              <form className="form" action={connectZinc}>
                {hidden}
                <Field label="Zinc API key" hint="In Zinc: Company settings → API keys">
                  <input name="api_key" type="password" autoComplete="off" minLength={16} maxLength={500} required />
                </Field>
                <Field label="Webhook signing token (optional)" hint="Only needed for automatic updates. Without it, press Refresh on a person’s record. Zinc supplies it: integrations@zincwork.com.">
                  <input name="signing_secret" type="password" autoComplete="off" minLength={16} maxLength={500} />
                </Field>
                <p className="small muted">Stored encrypted and never shown again.</p>
                <button className="button accent" type="submit">Connect Zinc</button>
              </form>
            ) : (
              <>
                {packageError && <p className="callout warn">{packageError}</p>}
                <form className="form" action={chooseZincPackage}>
                  {hidden}
                  <Field label="Package for new background checks">
                    <select name="package_id" defaultValue={zinc.package_id ?? ''} required>
                      <option value="" disabled>Choose…</option>
                      {packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                  <button className="button secondary small" type="submit">Save package</button>
                </form>
                <p className="small muted">
                  With a webhook signing token, Zinc sends updates to {env.siteUrl}/api/zinc/webhook/… automatically. Without one, press Refresh on a person’s record.
                </p>
                <details className="inline-edit">
                  <summary>Replace keys or disconnect</summary>
                  <form className="form" action={connectZinc}>
                    {hidden}
                    <Field label="New API key">
                      <input name="api_key" type="password" autoComplete="off" minLength={16} maxLength={500} required />
                    </Field>
                    <Field label="New webhook signing token (optional)" hint="Leave blank to keep the one already stored.">
                      <input name="signing_secret" type="password" autoComplete="off" minLength={16} maxLength={500} />
                    </Field>
                    <button className="button secondary small" type="submit">Replace keys</button>
                  </form>
                  <form className="spaced-top" action={disconnectZinc}>
                    {hidden}
                    <button className="button danger small" type="submit">Disconnect Zinc</button>
                  </form>
                </details>
              </>
            )}
          </div>
        </Panel>
      )}

      {tab === 'training' && (
        <Panel
          title="Training contact"
          description="When HR accepts an application form, the hub emails this person the candidate’s name and email, asking them to set the candidate up on SSCPD Training for KCSIE and Allergies and Anaphylaxis."
        >
          <form className="form panel-body" action={setTrainingContact}>
            {hidden}
            <div className="form-row">
              <Field label="Name">
                <input name="name" maxLength={120} defaultValue={trainingContact?.training_contact_name ?? ''} placeholder="e.g. Sam Example" />
              </Field>
              <Field label="Email" hint="Leave both empty to stop these emails.">
                <input name="email" type="email" maxLength={254} defaultValue={trainingContact?.training_contact_email ?? ''} placeholder="name@example.com" />
              </Field>
            </div>
            <SubmitButton className="button accent small" pendingText="Saving…">Save training contact</SubmitButton>
          </form>
        </Panel>
      )}

      {tab === 'roles' && (
        <Panel title="What each role can do" description="Extra access can be added to any role: Finance (franchises, profit share, payroll) and Operations (Pulse, rota).">
          <dl className="facts panel-body">
            {(Object.keys(roleHelp) as Role[]).map((r) => (
              <div key={r} className="contents">
                <dt>{roleLabels[r]}</dt>
                <dd>{roleHelp[r]}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
    </HubShell>
  );
}
