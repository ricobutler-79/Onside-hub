import Link from 'next/link';
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import { describeScreening, isOpenScreening, zincCheckName, zincCheckTone, type ScreeningRow } from '@/lib/zinc-labels';
import { refreshOpenZincChecks, refreshZincCheck } from './actions';

export const metadata = { title: 'Zinc checks' };

type Row = ScreeningRow & { person_id: string };
type PersonName = { id: string; first_name: string; last_name: string; status: string };

const sentence = (status: string) => {
  const words = status.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export default async function ZincPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const { data } = await supabase
    .from('screening_requests')
    .select('id, person_id, provider_request_id, package_name, status, status_v2, result, checks, report_url, dbs_certificate_number, dbs_issued_on, dbs_level, requested_at, last_synced_at')
    .eq('org_id', club.id)
    .order('requested_at', { ascending: false })
    .limit(200);
  const rows = (data ?? []) as Row[];
  const ids = [...new Set(rows.map((r) => r.person_id))];
  const { data: peopleData } = ids.length
    ? await supabase.from('people').select('id, first_name, last_name, status').eq('org_id', club.id).in('id', ids)
    : { data: [] };
  const people = new Map(((peopleData ?? []) as PersonName[]).map((p) => [p.id, p]));

  // Newest request per person leads; earlier ones follow in the same list.
  const tally = { waiting: 0, progress: 0, review: 0, clear: 0, attention: 0 };
  for (const r of rows) {
    const state = describeScreening(r);
    if (r.status === 'cancelled') continue;
    if (state.tone === 'bad') tally.attention += 1;
    else if (state.label === 'Ready for review') tally.review += 1;
    else if (state.tone === 'good') tally.clear += 1;
    else if (state.label === 'In progress') tally.progress += 1;
    else tally.waiting += 1;
  }
  const open = rows.filter((r) => r.provider_request_id && isOpenScreening(r)).length;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="zinc" root>
      <PageHeading
        tone="neutral"
        eyebrow="Compliance"
        title="Zinc checks"
        description="Every background check sent through Zinc, and where it has got to."
      >
        {open > 0 && (
          <form action={refreshOpenZincChecks}>
            <input type="hidden" name="club" value={club.slug} />
            <button className="button accent small" type="submit">
              <RefreshCw size={14} aria-hidden="true" /> Refresh {open} open check{open === 1 ? '' : 's'}
            </button>
          </form>
        )}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <section className="cr-overview" aria-label="Summary">
        <div className="cr-ready">
          <span className="cr-ready-figure">{tally.attention}</span>
          <strong>need attention</strong>
        </div>
        <ul className="cr-counts">
          <li><b>{tally.waiting}</b> waiting for the candidate</li>
          <li><b>{tally.progress}</b> in progress</li>
          <li><b>{tally.review}</b> ready for review</li>
          <li><b>{tally.clear}</b> all clear</li>
        </ul>
      </section>

      {rows.length === 0 ? (
        <Panel title="No checks yet">
          <p className="empty">
            No background checks have been sent through Zinc from here. Send one from a person’s Checks tab, or attach one
            that was started in Zinc already.
          </p>
        </Panel>
      ) : (
        rows.map((r) => {
          const person = people.get(r.person_id);
          const state = describeScreening(r);
          const name = person ? `${person.first_name} ${person.last_name}` : 'Former candidate';
          return (
            <section className="zinc" key={r.id} aria-label={`Zinc checks: ${name}`}>
              <header className="zinc-head">
                <span className="zinc-badge" aria-hidden="true"><ShieldCheck size={18} /></span>
                <h3>
                  {person
                    ? <Link href={`/${club.slug}/people/${person.id}?tab=checks`}>{name}</Link>
                    : name}
                </h3>
                {r.provider_request_id && (
                  <form action={refreshZincCheck}>
                    <input type="hidden" name="club" value={club.slug} />
                    <input type="hidden" name="screening_id" value={r.id} />
                    <button className="button secondary small" type="submit">
                      <RefreshCw size={14} aria-hidden="true" /> Refresh status
                    </button>
                  </form>
                )}
              </header>
              <p className="zinc-package">
                {r.package_name} · sent {formatDate(r.requested_at)}
                {r.last_synced_at && ` · updated ${formatDate(r.last_synced_at)}`}
              </p>
              <p><span className={`zinc-state is-${state.tone}`}>{state.label}</span></p>
              {r.checks.length > 0 && (
                <ul className="zinc-rows">
                  {r.checks.map((c, i) => (
                    <li key={`${c.type}-${i}`}>
                      <span>{zincCheckName(c.type)}</span>
                      <em className={`is-${zincCheckTone(c.status)}`}>{sentence(c.status)} in Zinc</em>
                    </li>
                  ))}
                </ul>
              )}
              {r.dbs_certificate_number && (
                <ul className="zinc-rows">
                  <li><span>DBS certificate</span><em>{r.dbs_certificate_number}</em></li>
                  <li><span>Issued</span><em>{formatDate(r.dbs_issued_on)}</em></li>
                </ul>
              )}
              <div className="zinc-actions">
                {person && <Link className="zinc-link" href={`/${club.slug}/people/${person.id}?tab=checks`}>Open their record</Link>}
                {r.report_url && (
                  <a className="zinc-link" href={r.report_url} target="_blank" rel="noopener noreferrer">
                    Open Zinc report <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            </section>
          );
        })
      )}
    </HubShell>
  );
}
