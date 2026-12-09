import { BellRing, MailCheck, Send } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { SubmitButton } from '@/components/submit-button';
import { BackLink, Flash, PageHeading, Pill, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { canRemind, detailsState, detailsStateLabels, type DetailsCheck, type DetailsState } from '@/lib/details-check';
import { formatDate } from '@/lib/labels';
import { inviteStaffDetails } from './actions';

export const metadata = { title: 'Details check' };
// Emailing the whole team takes a little while; give the send room to finish.
export const maxDuration = 60;

type PersonRow = { id: string; first_name: string; last_name: string; email: string | null; job_title: string | null; setting: string | null };

const FILTERS: (DetailsState | 'all')[] = ['all', 'not_invited', 'invited', 'confirmed', 'no_email'];

/** HR: invite all staff to sign in and check their own details, and see who has. */
export default async function DetailsCheckPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const [{ data: peopleRows }, { data: checkRows }] = await Promise.all([
    supabase.from('people').select('id, first_name, last_name, email, job_title, setting')
      .eq('org_id', club.id).eq('status', 'active').order('first_name').order('last_name').limit(1000),
    supabase.from('detail_checks').select('person_id, invited_at, invites, confirmed_at').eq('org_id', club.id),
  ]);
  const checks = new Map(((checkRows ?? []) as (DetailsCheck & { person_id: string })[]).map((c) => [c.person_id, c]));
  const now = Date.now();
  const staff = ((peopleRows ?? []) as PersonRow[]).map((person) => {
    const check = checks.get(person.id);
    return { person, check, state: detailsState(person, check), remind: canRemind(check, now) };
  });
  const count = (state: DetailsState) => staff.filter((s) => s.state === state).length;
  const toRemind = staff.filter((s) => s.remind).length;
  const filter = FILTERS.find((f) => f === param(query.show)) ?? 'all';
  const shown = staff.filter((s) => filter === 'all' || s.state === filter);
  const done = count('confirmed');
  const base = `/${club.slug}/people/details-check`;
  const hidden = <input type="hidden" name="club" value={club.slug} />;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={`/${club.slug}/people`}>People</BackLink>
      <PageHeading eyebrow="Your team" title="Details check"
        description="Email your staff a link to sign in, check their own details and confirm them." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <section className="jb" aria-label="Progress">
        <div className="jb-tiles dc-tiles">
          <div className="jb-tile"><span>Current staff</span><strong>{staff.length}</strong><small>on the hub</small></div>
          <div className="jb-tile dc-good"><span>Confirmed</span><strong>{done}</strong>
            <small>{staff.length ? Math.round((done / staff.length) * 100) : 0}% of the team</small></div>
          <div className={`jb-tile ${count('invited') ? 'is-us' : ''}`}><span>Invited, waiting</span><strong>{count('invited')}</strong><small>not confirmed yet</small></div>
          <div className="jb-tile"><span>Not invited</span><strong>{count('not_invited')}</strong><small>ready to email</small></div>
          <div className={`jb-tile ${count('no_email') ? 'is-stuck' : ''}`}><span>No email</span><strong>{count('no_email')}</strong><small>add one on their record</small></div>
        </div>
        <meter className="progress dc-meter" min={0} max={staff.length || 1} value={done} aria-label="Staff who have confirmed" />

        <div className="dc-send">
          <form action={inviteStaffDetails}>
            {hidden}
            <input type="hidden" name="scope" value="new" />
            <div>
              <h2><MailCheck size={17} aria-hidden="true" /> Invite everyone not yet invited</h2>
              <p>{count('not_invited')} {count('not_invited') === 1 ? 'person gets' : 'people get'} an Onside email with a one-time button to their details page.</p>
            </div>
            <label className="checkbox"><input type="checkbox" name="sure" required disabled={count('not_invited') === 0} /><span>Yes, email them now</span></label>
            <SubmitButton className="button accent" pendingText="Sending…">
              <Send size={15} aria-hidden="true" /> Send {count('not_invited')} {count('not_invited') === 1 ? 'invitation' : 'invitations'}
            </SubmitButton>
          </form>
          <form action={inviteStaffDetails}>
            {hidden}
            <input type="hidden" name="scope" value="remind" />
            <div>
              <h2><BellRing size={16} aria-hidden="true" /> Remind those who haven’t confirmed</h2>
              <p>{toRemind} invited more than a day ago and still to confirm.</p>
            </div>
            <label className="checkbox"><input type="checkbox" name="sure" required disabled={toRemind === 0} /><span>Yes, remind them now</span></label>
            <SubmitButton className="button secondary" pendingText="Sending…">
              <BellRing size={15} aria-hidden="true" /> Send {toRemind} {toRemind === 1 ? 'reminder' : 'reminders'}
            </SubmitButton>
          </form>
        </div>
      </section>

      <section className="panel">
        <div className="filter-bar">
          <nav className="chips" aria-label="Filter staff">
            {FILTERS.map((f) => (
              <a key={f} className="chip" href={f === 'all' ? base : `${base}?show=${f}`} aria-current={f === filter ? 'true' : undefined}>
                {f === 'all' ? `Everyone · ${staff.length}` : `${detailsStateLabels[f].label} · ${count(f)}`}
              </a>
            ))}
          </nav>
        </div>
        {shown.length === 0 ? (
          <p className="empty">Nobody here.</p>
        ) : (
          <ul className="dc-list">
            {shown.map(({ person, check, state, remind }) => (
              <li key={person.id} className={`is-${state}`}>
                <a className="dc-who" href={`/${club.slug}/people/${person.id}`}>
                  <strong>{person.first_name} {person.last_name}</strong>
                  <small>{[person.job_title, person.setting, person.email].filter(Boolean).join(' · ') || 'No details yet'}</small>
                </a>
                <span className="dc-when">
                  <Pill tone={detailsStateLabels[state].tone}>{detailsStateLabels[state].label}</Pill>
                  <small>
                    {state === 'confirmed' ? formatDate(check?.confirmed_at)
                      : state === 'invited' ? `Emailed ${formatDate(check?.invited_at)}${(check?.invites ?? 0) > 1 ? ` · ${check?.invites} times` : ''}`
                      : ''}
                  </small>
                </span>
                {(state === 'not_invited' || (state === 'invited' && remind)) ? (
                  <form action={inviteStaffDetails}>
                    {hidden}
                    <input type="hidden" name="scope" value="one" />
                    <input type="hidden" name="person_id" value={person.id} />
                    <SubmitButton className="button secondary small" pendingText="Sending…">
                      <Send size={14} aria-hidden="true" /> {state === 'invited' ? 'Remind' : 'Invite'}
                    </SubmitButton>
                  </form>
                ) : <span className="dc-none">{state === 'invited' ? 'Emailed today' : ''}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </HubShell>
  );
}
