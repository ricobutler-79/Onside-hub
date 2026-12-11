import Link from 'next/link';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { ScoreDots } from '@/components/staff-observation';
import { Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import {
  groupLabels, overviewCounts, overviewLines, stateLabels,
  type OverviewGroup, type OverviewObservation, type OverviewState,
} from '@/lib/observation-overview';
import { averageScore, contextLabels, isContext, type StaffRatings } from '@/lib/staff-observation';

export const metadata = { title: 'Observations' };

type Row = OverviewObservation & { id: string; ratings: StaffRatings | null };

const SHOW: { key: 'all' | OverviewGroup; label: string }[] = [
  { key: 'all', label: 'All staff' },
  { key: 'progress', label: groupLabels.progress },
  { key: 'never', label: groupLabels.never },
  { key: 'observed', label: groupLabels.observed },
];

const stateTone: Record<OverviewState, 'good' | 'warn' | 'info' | 'neutral'> = {
  ready: 'info', waiting_self: 'warn', waiting_read: 'warn', never: 'neutral', observed: 'good',
};

/** HR managers and the owner: every member of staff's observations, organised by person. */
export default async function ObservationsPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const [{ data: staffRows }, { data: obsRows }] = await Promise.all([
    supabase.from('people').select('id, first_name, last_name').eq('org_id', club.id).eq('status', 'active'),
    // Row level security: HR managers and the owner only.
    supabase.from('staff_observations')
      .select('id, person_id, status, context, planned_for, observed_on, ratings, self_at, read_at, replied_at, created_at')
      .eq('org_id', club.id).order('created_at', { ascending: false }).limit(2000),
  ]);
  const lines = overviewLines((staffRows ?? []) as { id: string; first_name: string; last_name: string }[], (obsRows ?? []) as Row[]);
  const counts = overviewCounts(lines);
  const shown = param(query.show);
  const show = SHOW.some((s) => s.key === shown) ? (shown as (typeof SHOW)[number]['key']) : 'all';
  const groups = (['progress', 'never', 'observed'] as OverviewGroup[]).filter((g) => show === 'all' || show === g);
  const base = `/${club.slug}`;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="observations" root>
      <PageHeading
        eyebrow="Your team"
        title="Observations"
        description="Every member of staff, what’s next for their observation and how the last one went. Only HR managers and the owner can see this."
      />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="chips ob-chips" role="group" aria-label="Show">
        {SHOW.map((s) => (
          <Link key={s.key} className="chip" href={s.key === 'all' ? '?' : `?show=${s.key}`} aria-current={show === s.key ? 'true' : undefined}>
            {s.label}{s.key !== 'all' && <span className="ob-count">{counts[s.key]}</span>}
          </Link>
        ))}
      </div>

      {lines.length === 0 && (
        <Panel title="No staff yet"><p className="empty">Active staff appear here once they’ve joined.</p></Panel>
      )}

      {groups.map((group) => {
        const inGroup = lines.filter((l) => l.group === group);
        if (inGroup.length === 0) return null;
        return (
          <Panel key={group} title={groupLabels[group]} description={`${inGroup.length} ${inGroup.length === 1 ? 'person' : 'people'}`}>
            <ul className="so-list ob-list">
              {inGroup.map((line) => {
                const latest = line.latest as Row | null;
                const open = line.open as Row | null;
                const latestContext = latest && isContext(latest.context) ? latest.context : 'schools';
                const average = latest ? averageScore(latest.ratings, latestContext) : null;
                const next = open && open.status !== 'shared'
                  ? `${isContext(open.context) ? contextLabels[open.context] : 'Observation'}${open.planned_for ? `, planned for ${formatDate(open.planned_for)}` : ''}`
                  : null;
                return (
                  <li key={line.person.id}>
                    <Link href={`${base}/people/${line.person.id}/observations`}>
                      <span className="so-list-main">
                        <strong>{line.person.first_name} {line.person.last_name}</strong>
                        <small>
                          {latest ? `Last observed ${formatDate(latest.observed_on)} · ${contextLabels[latestContext]}` : 'No observations shared yet'}
                          {line.observations.length > 1 ? ` · ${line.observations.length} in total` : ''}
                          {next ? ` · Next: ${next}` : ''}
                        </small>
                      </span>
                      {latest && <ScoreDots ratings={latest.ratings} context={latestContext} />}
                      {average !== null && <span className="so-average" title="Average of the last observation's scored standards">{average.toFixed(1)}</span>}
                      <Pill tone={stateTone[line.state]}>{stateLabels[line.state]}</Pill>
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}

      <p className="ob-foot"><ClipboardCheck size={14} aria-hidden="true" /> To plan an observation, open the person and choose a PE lesson or a wraparound session.</p>
    </HubShell>
  );
}
