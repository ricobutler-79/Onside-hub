import { headers } from 'next/headers';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDate, formatDateTime, idCheckOutcomeLabels } from '@/lib/labels';
import { setSchoolEnabled } from './actions';
import { AddSchoolForm, ResetPasscodeForm } from './passcode-forms';

export const metadata = { title: 'School ID checks' };

type School = { id: string; name: string; enabled: boolean; created_at: string; last_used_at: string | null };
type LogRow = {
  id: number;
  outcome: string;
  checked_at: string;
  id_check_schools: { name: string } | null;
  people: { first_name: string; last_name: string } | null;
};

/** OnsideID: which schools can check staff, their passcodes, and every check made. */
export default async function SchoolChecksPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const [schoolsResult, logResult] = await Promise.all([
    supabase.from('id_check_schools').select('id, name, enabled, created_at, last_used_at')
      .eq('org_id', club.id).order('name'),
    supabase.from('id_checks')
      .select('id, outcome, checked_at, id_check_schools ( name ), people ( first_name, last_name )')
      .eq('org_id', club.id).order('checked_at', { ascending: false }).limit(100),
  ]);
  const schools = (schoolsResult.data ?? []) as School[];
  const log = (logResult.data ?? []) as unknown as LogRow[];
  const host = (await headers()).get('host') ?? 'hub.teamonside.co.uk';
  const checkLink = `https://${host}/check/${club.slug}`;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="people">
      <BackLink href={`/${club.slug}/people`}>People</BackLink>
      <PageHeading eyebrow="OnsideID" title="School ID checks"
        description="Schools can check that a visitor works for you and is cleared to work with children. They need the check page link, their own passcode, and the visitor’s DBS certificate number." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel title="Link to give schools">
        <div className="panel-body">
          <p><code className="no-break">{checkLink}</code></p>
          <p className="small muted">
            Schools see only the visitor’s name, role, photo, whether they’re cleared, and the month of their DBS check.
            Staff see their own live ID in the Onside portal.
          </p>
        </div>
      </Panel>

      <div className="grid-even">
        <Panel title="Add a school" description="Each school gets its own passcode, so you can switch one off without affecting the others.">
          <AddSchoolForm club={club.slug} />
        </Panel>

        <Panel title={`${schools.length} school${schools.length === 1 ? '' : 's'}`}>
          {schools.length === 0 ? (
            <p className="empty">No schools yet.</p>
          ) : (
            <table className="table">
              <tbody>
                {schools.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.name}</strong>{' '}
                      <Pill tone={s.enabled ? 'good' : 'neutral'}>{s.enabled ? 'On' : 'Switched off'}</Pill>
                      <small>Added {formatDate(s.created_at)} · {s.last_used_at ? `last used ${formatDateTime(s.last_used_at)}` : 'not used yet'}</small>
                    </td>
                    <td>
                      <div className="button-row">
                        <ResetPasscodeForm club={club.slug} schoolId={s.id} />
                        <form action={setSchoolEnabled}>
                          <input type="hidden" name="club" value={club.slug} />
                          <input type="hidden" name="school_id" value={s.id} />
                          <input type="hidden" name="enabled" value={s.enabled ? 'no' : 'yes'} />
                          <button className="button secondary small" type="submit">{s.enabled ? 'Switch off' : 'Switch on'}</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel title="Recent checks" description="The last 100 checks, including wrong passcodes. Many wrong passcodes may mean someone is guessing.">
        {log.length === 0 ? (
          <p className="empty">No checks yet.</p>
        ) : (
          <table className="table">
            <thead>
              <tr><th>When</th><th>School</th><th>Result</th></tr>
            </thead>
            <tbody>
              {log.map((row) => {
                const outcome = idCheckOutcomeLabels[row.outcome] ?? { label: row.outcome, tone: 'neutral' as const };
                return (
                  <tr key={row.id}>
                    <td>{formatDateTime(row.checked_at)}</td>
                    <td>{row.id_check_schools?.name ?? '—'}</td>
                    <td>
                      <Pill tone={outcome.tone}>{outcome.label}</Pill>
                      {row.people && <small>{row.people.first_name} {row.people.last_name}</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </HubShell>
  );
}
