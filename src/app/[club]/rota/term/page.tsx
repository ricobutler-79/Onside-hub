import Link from 'next/link';
import { AlertTriangle, CopyPlus, Send, Trash2 } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireOperations } from '@/lib/auth';
import { formatDate } from '@/lib/labels';
import { addWeeks, mondayOf } from '@/lib/pulse/weeks';
import type { Site } from '@/lib/types';
import { copyWeek, decideDraft } from '../actions';

export const metadata = { title: 'New term' };

type DraftWeek = { week_start: string; shifts: number; open_shifts: number; sites: number };

const friday = (monday: string) => {
  const d = new Date(`${monday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4);
  return d.toISOString().slice(0, 10);
};
const sunday = (monday: string) => {
  const d = new Date(`${monday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
};

/**
 * New term: copy a good week across the term's dates as a draft, check it on the week
 * grid, then publish. Staff see nothing and payroll counts nothing until it's published.
 */
export default async function NewTermPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireOperations(slug);

  const [latestResult, sitesResult, draftsResult] = await Promise.all([
    supabase.from('shifts').select('shift_date').eq('org_id', club.id).eq('status', 'planned')
      .order('shift_date', { ascending: false }).limit(1),
    supabase.from('sites').select('id, name').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('rota_draft_weeks').select('week_start, shifts, open_shifts, sites').eq('org_id', club.id).order('week_start'),
  ]);
  const sites = (sitesResult.data ?? []) as Pick<Site, 'id' | 'name'>[];
  const drafts = (draftsResult.data ?? []) as DraftWeek[];
  const latest = (latestResult.data ?? [])[0] as { shift_date: string } | undefined;
  // Suggest the last week that has shifts as the one to copy, and the week after to start.
  const source = mondayOf(latest ? new Date(`${latest.shift_date}T12:00:00Z`) : new Date());
  const firstDraft = drafts[0];
  const lastDraft = drafts[drafts.length - 1];
  const draftShifts = drafts.reduce((n, d) => n + d.shifts, 0);
  const draftOpen = drafts.reduce((n, d) => n + d.open_shifts, 0);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="rota">
      <BackLink href={`/${club.slug}/rota`}>Rota</BackLink>
      <PageHeading eyebrow="Operations" title="New term"
        description="Copy a week you’re happy with across the new term, check it, then publish it to staff." />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel title="1. Copy a week" description="Every shift in that week is repeated on the same weekday, from the first day to the last. It’s made as a draft.">
        <form className="form panel-body" action={copyWeek}>
          <input type="hidden" name="club" value={club.slug} />
          <div className="form-row three">
            <Field label="Week to copy" hint="Any day in that week.">
              <input name="source" type="date" defaultValue={source} required />
            </Field>
            <Field label="First day of the new term"><input name="from" type="date" defaultValue={addWeeks(source, 1)} required /></Field>
            <Field label="Last day"><input name="to" type="date" required /></Field>
          </div>
          <Field label="Sites">
            <select name="site_id" defaultValue="">
              <option value="">All sites</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name} only</option>)}
            </select>
          </Field>
          <button className="button accent" type="submit"><CopyPlus size={16} aria-hidden="true" /> Make the draft</button>
          <p className="small muted">
            For half term, copy up to the Friday before, then copy again from the Monday after. A site that already has shifts on a day is left alone,
            so nothing is doubled. If someone has left or is already working at that time, their shift is left as “Needs cover”.
          </p>
        </form>
      </Panel>

      <Panel title="2. Check and publish"
        description={drafts.length ? 'Staff can’t see draft shifts and payroll doesn’t count them until you publish.' : undefined}>
        {!firstDraft || !lastDraft ? (
          <p className="empty">No drafts. Everything on the rota is published.</p>
        ) : (
          <>
            <table className="table">
              <tbody>
                {drafts.map((d) => (
                  <tr key={d.week_start}>
                    <td>
                      <Link href={`/${club.slug}/rota?week=${d.week_start}`}>w/c {formatDate(d.week_start)}</Link>
                      <small>{d.shifts} shift{d.shifts === 1 ? '' : 's'} · {d.sites} site{d.sites === 1 ? '' : 's'}</small>
                    </td>
                    <td>
                      {d.open_shifts > 0
                        ? <Pill tone="bad"><AlertTriangle size={12} aria-hidden="true" /> {d.open_shifts} need cover</Pill>
                        : <Pill tone="good">All covered</Pill>}
                    </td>
                    <td>
                      <form action={decideDraft}>
                        <input type="hidden" name="club" value={club.slug} />
                        <input type="hidden" name="from" value={d.week_start} />
                        <input type="hidden" name="to" value={sunday(d.week_start)} />
                        <button className="button secondary small" type="submit" name="intent" value="publish">Publish this week</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <form className="panel-body" action={decideDraft}>
              <input type="hidden" name="club" value={club.slug} />
              <input type="hidden" name="from" value={firstDraft.week_start} />
              <input type="hidden" name="to" value={sunday(lastDraft.week_start)} />
              <p>
                <strong>{draftShifts} draft shift{draftShifts === 1 ? '' : 's'}</strong>, {formatDate(firstDraft.week_start)} to {formatDate(friday(lastDraft.week_start))}
                {draftOpen > 0 ? ` · ${draftOpen} still need cover (you can publish and fill them later)` : ''}
              </p>
              <div className="button-row">
                <button className="button accent" type="submit" name="intent" value="publish"><Send size={16} aria-hidden="true" /> Publish all</button>
                <button className="button secondary" type="submit" name="intent" value="discard"><Trash2 size={16} aria-hidden="true" /> Discard all drafts</button>
              </div>
            </form>
          </>
        )}
      </Panel>
    </HubShell>
  );
}
