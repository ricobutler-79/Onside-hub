import Link from 'next/link';
import { Activity, Crown, PoundSterling, Search, Send, ShieldCheck, User } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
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
  resetTwoStep,
  setAccess,
} from './actions';

export const metadata = { title: 'Team & access' };

type Member = { user_id: string; email: string; role: Role; can_finance: boolean; can_operations: boolean; added_at: string };

const roleHelp: Record<Role, string> = {
  owner: 'Everything, including team and access.',
  hr_manager: 'Everything a recruiter can do, plus: verifies checks, sees identity documents and safeguarding records, approves starts.',
  recruiter: 'Manages applicants, references and recruitment steps. Can’t verify checks or see identity documents.',
  staff: 'Can see their own record only.',
};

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
  { key: 'roles', label: 'What each role can do' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export default async function TeamPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, userId, finance, operations } = await requireMember(slug, ['owner']);

  const { data } = await supabase.rpc('team_members', { p_org: club.id });
  const members = (data ?? []) as Member[];

  const { data: zincRow } = await supabase
    .from('zinc_connections')
    .select('package_id, package_name, connected_at')
    .eq('org_id', club.id)
    .maybeSingle();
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
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="team">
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
          <Link key={t.key} className="tab" href={t.key === 'team' ? '?' : `?tab=${t.key}`} aria-current={t.key === tab ? 'page' : undefined}>
            {t.label}
            {t.key === 'team' && <span className="tab-count">{members.length}</span>}
          </Link>
        ))}
      </nav>

      {tab === 'team' && (
        <Panel title={`${members.length} team member${members.length === 1 ? '' : 's'}`}
          actions={<Link className="button accent small" href="?tab=invite">Invite someone</Link>}>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Extra access</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.user_id}>
                    <td>
                      {m.email}
                      <small>Added {formatDate(m.added_at)}</small>
                    </td>
                    <td>
                      <form className="button-row" action={changeRole}>
                        {hidden}
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <label className="visually-hidden" htmlFor={`role-${m.user_id}`}>Role</label>
                        <select id={`role-${m.user_id}`} name="role" defaultValue={m.role}>
                          {Object.entries(roleLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                        <button className="button secondary small" type="submit">Save</button>
                      </form>
                    </td>
                    <td>
                      {m.role === 'owner' ? (
                        <Pill tone="good">Everything</Pill>
                      ) : (
                        <div className="button-row">
                          {(['finance', 'operations'] as const).map((area) => {
                            const allowed = area === 'finance' ? m.can_finance : m.can_operations;
                            return (
                              <form key={area} action={setAccess}>
                                {hidden}
                                <input type="hidden" name="user_id" value={m.user_id} />
                                <input type="hidden" name="area" value={area} />
                                <input type="hidden" name="allowed" value={allowed ? 'false' : 'true'} />
                                <button className={`button small ${allowed ? 'accent' : 'secondary'}`} type="submit"
                                  title={area === 'finance' ? 'Franchises, profit share and payroll' : 'Pulse and the rota'}>
                                  {area === 'finance' ? 'Finance' : 'Operations'}: {allowed ? 'on' : 'off'}
                                </button>
                              </form>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td>
                      {m.user_id === userId ? (
                        <Pill>You</Pill>
                      ) : (
                        <div className="button-row">
                          <form action={resetTwoStep}>
                            {hidden}
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <button className="button secondary small" type="submit">Reset two-step</button>
                          </form>
                          <form action={removeMember}>
                            {hidden}
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <button className="button secondary small" type="submit">Remove</button>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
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

            <button className="button accent" type="submit"><Send size={16} aria-hidden="true" /> Send invitation</button>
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
                <Field label="Webhook signing token" hint="Zinc supplies this. Ask integrations@zincwork.com if you don’t have one.">
                  <input name="signing_secret" type="password" autoComplete="off" minLength={16} maxLength={500} required />
                </Field>
                <p className="small muted">Both are stored encrypted and are never shown again.</p>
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
                  Zinc sends updates to {env.siteUrl}/api/zinc/webhook/… automatically.
                </p>
                <details className="inline-edit">
                  <summary>Replace keys or disconnect</summary>
                  <form className="form" action={connectZinc}>
                    {hidden}
                    <Field label="New API key">
                      <input name="api_key" type="password" autoComplete="off" minLength={16} maxLength={500} required />
                    </Field>
                    <Field label="New webhook signing token">
                      <input name="signing_secret" type="password" autoComplete="off" minLength={16} maxLength={500} required />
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
