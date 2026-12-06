import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatDateTime, formatMonth, formatPounds } from '@/lib/labels';
import { COST_CATEGORIES, MONTH, formatBps, moveMonth, statusPill } from '@/lib/profit-share';
import type { ProfitLine, ProfitMonthTotals, ProfitStatementRow } from '@/lib/types';
import {
  addLine, copyCostsForward, copyRecurring, deleteLine, markReady, openMonth, publishMonth, reopenMonth, saveSchoolNote,
} from '../../actions';

export const metadata = { title: 'Profit share month' };

type Totals = ProfitMonthTotals & { loss_rule: string | null; starts_month: string | null };
type MonthRow = { id: string; school_note: string; ready_by: string | null; ready_at: string | null };

export default async function ProfitMonthPage({ params, searchParams }: PageProps<{ club: string; siteId: string; month: string }>) {
  const { club: slug, siteId, month } = await params;
  const query = await searchParams;
  if (!MONTH.test(month)) notFound();
  const { supabase, club, role, email, finance, operations, userId } = await requireFinance(slug);

  const [totalsResult, siteResult] = await Promise.all([
    supabase.from('profit_month_totals').select('*').eq('org_id', club.id).eq('site_id', siteId).eq('month', `${month}-01`).maybeSingle(),
    supabase.from('sites').select('id, name').eq('org_id', club.id).eq('id', siteId).maybeSingle(),
  ]);
  const site = siteResult.data as { id: string; name: string } | null;
  if (!site) notFound();
  const totals = totalsResult.data as Totals | null;
  const base = `/${club.slug}/profit-share`;
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="site_id" value={site.id} />
      <input type="hidden" name="month" value={month} />
      {totals && <input type="hidden" name="month_id" value={totals.id} />}
    </>
  );
  const nav = (
    <>
      <Link className="button secondary" href={`${base}/${site.id}/${moveMonth(month, -1)}`} aria-label="Previous month"><ChevronLeft size={16} aria-hidden="true" /></Link>
      <Link className="button secondary" href={`${base}/${site.id}/${moveMonth(month, 1)}`} aria-label="Next month"><ChevronRight size={16} aria-hidden="true" /></Link>
    </>
  );

  if (!totals) {
    return (
      <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
        <BackLink href={`${base}/${site.id}`}>{site.name}</BackLink>
        <PageHeading eyebrow="Profit share" title={`${site.name} · ${formatMonth(month)}`}>{nav}</PageHeading>
        <Flash notice={param(query.notice)} error={param(query.error)} />
        <Panel title="Not started">
          <form className="button-row panel-body" action={openMonth}>
            {hidden}
            <button className="button primary" type="submit">Start {formatMonth(month)}</button>
          </form>
        </Panel>
      </HubShell>
    );
  }

  const [linesResult, monthResult, statementsResult] = await Promise.all([
    supabase.from('profit_lines').select('id, kind, line_date, category, description, amount_pence, recurring, week_start, standing_id')
      .eq('month_id', totals.id).order('created_at'),
    supabase.from('profit_months').select('id, school_note, ready_by, ready_at').eq('id', totals.id).single(),
    supabase.from('profit_statements')
      .select('id, site_id, month_id, month, version, school_share_pence, amendment_reason, published_at, superseded_at, withdrawn_at, withdrawn_reason')
      .eq('month_id', totals.id).order('version', { ascending: false }),
  ]);
  const lines = (linesResult.data ?? []) as ProfitLine[];
  const row = monthResult.data as MonthRow;
  const statements = (statementsResult.data ?? []) as ProfitStatementRow[];
  const income = lines.filter((l) => l.kind === 'income');
  const costs = lines.filter((l) => l.kind === 'cost');
  const draft = totals.status === 'draft';
  const current = statements.find((s) => !s.superseded_at && !s.withdrawn_at);
  const published = statements.length > 0;

  // The same checks the database makes before a month can be marked ready.
  const issues = [
    !totals.loss_rule && 'Set up the agreement for this site first.',
    totals.school_share_bps == null && 'Add the school’s percentage for this month.',
    totals.starts_month && totals.starts_month > totals.month && 'This month is before the agreement starts.',
    totals.income_lines === 0 && 'Add the month’s income (enter £0.00 for a month with none).',
  ].filter(Boolean) as string[];

  const lineTable = (rows: ProfitLine[], kind: 'income' | 'cost') =>
    rows.length === 0 ? (
      <p className="empty">{kind === 'income' ? 'No income yet.' : 'No costs yet.'}</p>
    ) : (
      <table className="table">
        <tbody>
          {rows.map((l) => (
            <tr key={l.id}>
              <td>
                {l.description}
                <small>
                  {[kind === 'cost' && l.category, !l.week_start && l.line_date && formatDate(l.line_date), l.recurring && 'Recurring',
                    l.week_start && 'Weekly sales', l.standing_id && 'Standing cost'].filter(Boolean).join(' · ')}
                </small>
              </td>
              <td>{formatPounds(l.amount_pence)}</td>
              {draft && (
                <td>
                  {l.week_start ? (
                    <Link className="small" href={`${base}/${site.id}/weeks`}>Change</Link>
                  ) : l.standing_id ? (
                    <Link className="small" href={`${base}/${site.id}`}>Change</Link>
                  ) : (
                    <form action={deleteLine}>
                      {hidden}
                      <input type="hidden" name="line_id" value={l.id} />
                      <button className="button secondary small" type="submit" aria-label={`Remove ${l.description}`}>Remove</button>
                    </form>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={`${base}/${site.id}`}>{site.name}</BackLink>
      <PageHeading eyebrow="Profit share" title={`${site.name} · ${formatMonth(month)}`}>
        <Pill tone={statusPill[totals.status].tone}>{statusPill[totals.status].label}</Pill>
        {nav}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="stat-row spaced">
        <div className="stat"><span>Income</span><strong>{formatPounds(totals.income_pence)}</strong></div>
        <div className="stat"><span>Costs</span><strong>{formatPounds(totals.cost_pence)}</strong></div>
        <div className="stat"><span>Profit</span><strong>{formatPounds(totals.profit_pence)}</strong></div>
        <div className="stat">
          <span>School share</span><strong>{formatPounds(totals.school_share_pence)}</strong>
          <small>{formatBps(totals.school_share_bps)} of {formatPounds(totals.share_base_pence)}</small>
        </div>
      </div>

      <div className="grid-sidebar">
        <div>
          <Panel title="Income"
            actions={<Link className="button secondary small" href={`${base}/${site.id}/weeks`}>Weekly sales</Link>}>
            {lineTable(income, 'income')}
            {draft && (
              <form className="form panel-body" action={addLine}>
                {hidden}
                <input type="hidden" name="kind" value="income" />
                <div className="form-row three">
                  <Field label="Description"><input name="description" maxLength={160} placeholder="Bookings" required /></Field>
                  <Field label="Date (optional)"><input name="line_date" type="date" /></Field>
                  <Field label="Amount (£)"><input name="amount" inputMode="decimal" placeholder="0.00" maxLength={20} required /></Field>
                </div>
                <button className="button secondary small" type="submit">Add income</button>
              </form>
            )}
          </Panel>

          <Panel title="Costs"
            actions={draft ? (
              <form action={copyRecurring}>
                {hidden}
                <button className="button secondary small" type="submit">Copy recurring costs from last month</button>
              </form>
            ) : undefined}>
            {lineTable(costs, 'cost')}
            {draft && (
              <form className="form panel-body" action={addLine}>
                {hidden}
                <input type="hidden" name="kind" value="cost" />
                <div className="form-row">
                  <Field label="Category">
                    <select name="category" defaultValue="Staffing">
                      {COST_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </Field>
                  <Field label="Description"><input name="description" maxLength={160} placeholder="Wages" required /></Field>
                </div>
                <div className="form-row">
                  <Field label="Date (optional)"><input name="line_date" type="date" /></Field>
                  <Field label="Amount (£)"><input name="amount" inputMode="decimal" placeholder="0.00" maxLength={20} required /></Field>
                </div>
                <label className="checkbox"><input type="checkbox" name="recurring" /> Recurring: copy it into next month</label>
                <button className="button secondary small" type="submit">Add cost</button>
              </form>
            )}
            {costs.some((l) => !l.standing_id) && (
              <form className="button-row panel-body" action={copyCostsForward}>
                {hidden}
                <button className="button secondary small" type="submit">Copy these costs to {formatMonth(moveMonth(month, 1))}</button>
                <span className="small muted">Standing costs are added there by themselves.</span>
              </form>
            )}
          </Panel>
        </div>

        <div>
          <Panel title={totals.status === 'draft' ? 'Ready to check?' : totals.status === 'ready' ? 'Publish' : 'Published'}>
            <div className="panel-body form">
              {totals.status === 'draft' && (
                issues.length > 0 ? (
                  <ul className="small">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
                ) : (
                  <form className="form" action={markReady}>
                    {hidden}
                    <label className="checkbox"><input type="checkbox" name="confirmed" required /> The income and costs are complete and checked</label>
                    <button className="button primary" type="submit">Mark as ready</button>
                  </form>
                )
              )}

              {totals.status === 'ready' && (
                <>
                  <p className="small">Marked ready {formatDateTime(row.ready_at)}.</p>
                  {row.ready_by === userId && (
                    <p className="small muted">If someone else in the club has finance access, they need to publish it: a second pair of eyes on every statement.</p>
                  )}
                  <form className="form" action={publishMonth}>
                    {hidden}
                    {published && (
                      <Field label="What changed? (shown to the school)">
                        <textarea name="reason" maxLength={1000} minLength={5} required />
                      </Field>
                    )}
                    <button className="button primary" type="submit">{published ? 'Publish revised statement' : 'Publish to the school'}</button>
                  </form>
                </>
              )}

              {totals.status === 'published' && current && (
                <p><Link href={`${base}/statements/${current.id}`}>View the statement (v{current.version})</Link></p>
              )}

              {totals.status !== 'draft' && (
                <form action={reopenMonth}>
                  {hidden}
                  <button className="button secondary small" type="submit">
                    {totals.status === 'published' ? 'Reopen to amend' : 'Back to draft'}
                  </button>
                </form>
              )}
            </div>
          </Panel>

          <Panel title="Note to the school" description="Optional. Printed on the statement.">
            {draft ? (
              <form className="form panel-body" action={saveSchoolNote}>
                {hidden}
                <textarea name="school_note" maxLength={2000} defaultValue={row.school_note} aria-label="Note to the school" />
                <button className="button secondary small" type="submit">Save note</button>
              </form>
            ) : (
              <p className="panel-body small">{row.school_note || <span className="muted">No note.</span>}</p>
            )}
          </Panel>

          {statements.length > 0 && (
            <Panel title="Versions">
              <table className="table">
                <tbody>
                  {statements.map((s) => (
                    <tr key={s.id}>
                      <td><Link href={`${base}/statements/${s.id}`}>v{s.version}</Link><small>{formatDate(s.published_at)}</small></td>
                      <td>{formatPounds(s.school_share_pence)}</td>
                      <td>{s.withdrawn_at ? <Pill tone="bad">Withdrawn</Pill> : s.superseded_at ? <Pill>Replaced</Pill> : <Pill tone="good">Current</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </div>
      </div>
    </HubShell>
  );
}
