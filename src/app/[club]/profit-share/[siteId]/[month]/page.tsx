import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Copy, Eye, Pencil, Plus, Receipt, Repeat, TrendingUp, X } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatDateTime, formatMonth, formatPounds } from '@/lib/labels';
import { COST_CATEGORIES, MONTH, formatBps, moveMonth, statusPill } from '@/lib/profit-share';
import type { ProfitLine, ProfitMonthTotals, ProfitStatementRow } from '@/lib/types';
import {
  addLine, copyCostsForward, copyRecurring, deleteLine, markReady, openMonth, publishMonth, reopenMonth, saveSchoolNote, updateLine,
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
      <Link className="button secondary" href={`${base}/${site.id}/school-view`}><Eye size={16} aria-hidden="true" /> School view</Link>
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

  const here = `${base}/${site.id}/${month}`;
  const editing = param(query.edit);   // the line being changed in place, if any
  // Pence as the text for an amount box (no £ or commas), e.g. 500000 → "5000.00".
  const poundsInput = (pence: number) => `${pence < 0 ? '-' : ''}${Math.floor(Math.abs(pence) / 100)}.${String(Math.abs(pence) % 100).padStart(2, '0')}`;

  // Bar lengths only: every figure shown comes from profit_month_totals.
  const scale = Math.max(totals.income_pence, totals.cost_pence, 1);
  const loss = totals.profit_pence < 0;

  const lineList = (rows: ProfitLine[], kind: 'income' | 'cost') =>
    rows.length === 0 ? (
      <p className="ps-empty">{kind === 'income' ? 'No income yet. Add weekly sales or a line below.' : 'No costs yet. Add a line below or copy last month’s recurring costs.'}</p>
    ) : (
      <ul className="ps-lines">
        {rows.map((l) => draft && l.id === editing && !l.week_start && !l.standing_id ? (
          <li key={l.id} className="is-editing">
            <form className={kind === 'cost' ? 'ps-add ps-edit is-cost' : 'ps-add ps-edit'} action={updateLine}>
              {hidden}
              <input type="hidden" name="line_id" value={l.id} />
              <input type="hidden" name="kind" value={kind} />
              {kind === 'cost' && (
                <select className="ps-add-cat" name="category" defaultValue={l.category} aria-label="Cost category">
                  {(COST_CATEGORIES as readonly string[]).includes(l.category) ? null : <option>{l.category}</option>}
                  {COST_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              )}
              {kind === 'income' && (
                <span className="ps-add-date"><CalendarDays size={16} aria-hidden="true" /><input name="line_date" type="date" defaultValue={l.line_date ?? ''} aria-label="Date (optional)" /></span>
              )}
              <input className="ps-add-desc" name="description" maxLength={160} defaultValue={l.description} aria-label="Description" required />
              {kind === 'cost' && (
                <span className="ps-add-date"><CalendarDays size={16} aria-hidden="true" /><input name="line_date" type="date" defaultValue={l.line_date ?? ''} aria-label="Date (optional)" /></span>
              )}
              <span className="ps-add-amount"><span aria-hidden="true">£</span><input name="amount" inputMode="decimal" defaultValue={poundsInput(l.amount_pence)} maxLength={20} aria-label="Amount in pounds" required /></span>
              {kind === 'cost' && (
                <label className="ps-add-repeat" title="Recurring: copy it into next month"><input type="checkbox" name="recurring" defaultChecked={l.recurring} /><Repeat size={16} aria-hidden="true" /><span className="visually-hidden">Recurring: copy it into next month</span></label>
              )}
              <button className="ps-add-go" type="submit" aria-label={`Save ${l.description}`}><Check size={20} aria-hidden="true" /></button>
              <Link className="ps-edit-cancel" href={here} scroll={false} aria-label="Cancel"><X size={18} aria-hidden="true" /></Link>
            </form>
          </li>
        ) : (
          <li key={l.id} className={l.week_start || l.standing_id ? 'is-auto' : undefined}>
            <span className="ps-line-what">
              <strong>{l.description}</strong>
              <small>
                {kind === 'cost' && <span className="ps-tag">{l.category}</span>}
                {[!l.week_start && l.line_date && formatDate(l.line_date), l.recurring && 'Recurring',
                  l.week_start && 'Weekly sales', l.standing_id && 'Standing cost'].filter(Boolean).join(' · ')}
              </small>
            </span>
            <span className="ps-line-amount">{formatPounds(l.amount_pence)}</span>
            {draft && (
              <span className="ps-line-action">
                {l.week_start ? (
                  <Link href={`${base}/${site.id}/weeks`} aria-label={`Change ${l.description}`}><Pencil size={15} aria-hidden="true" /></Link>
                ) : l.standing_id ? (
                  <Link href={`${base}/${site.id}`} aria-label={`Change ${l.description}`}><Pencil size={15} aria-hidden="true" /></Link>
                ) : (
                  <>
                    <Link href={`${here}?edit=${l.id}`} scroll={false} aria-label={`Change ${l.description}`}><Pencil size={15} aria-hidden="true" /></Link>
                    <form action={deleteLine}>
                      {hidden}
                      <input type="hidden" name="line_id" value={l.id} />
                      <button type="submit" aria-label={`Remove ${l.description}`}><X size={16} aria-hidden="true" /></button>
                    </form>
                  </>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={`${base}/${site.id}`}>{site.name}</BackLink>
      <PageHeading eyebrow="Profit share" title={`${site.name} · ${formatMonth(month)}`}>
        <Pill tone={statusPill[totals.status].tone}>{statusPill[totals.status].label}</Pill>
        {nav}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="ps-month">
        <div className="ps-ledger">
          <section className="ps-card is-income">
            <header className="ps-card-head">
              <h2><TrendingUp size={18} aria-hidden="true" /> Income</h2>
              <span className="ps-card-total">{formatPounds(totals.income_pence)}</span>
              <Link className="button secondary small" href={`${base}/${site.id}/weeks`}><CalendarDays size={15} aria-hidden="true" /> Weekly sales</Link>
            </header>
            {lineList(income, 'income')}
            {draft && (
              <form className="ps-add" action={addLine}>
                {hidden}
                <input type="hidden" name="kind" value="income" />
                <span className="ps-add-date"><CalendarDays size={16} aria-hidden="true" /><input name="line_date" type="date" aria-label="Date (optional)" /></span>
                <input className="ps-add-desc" name="description" maxLength={160} placeholder="Description, e.g. Bookings" aria-label="Income description" required />
                <span className="ps-add-amount"><span aria-hidden="true">£</span><input name="amount" inputMode="decimal" placeholder="0.00" maxLength={20} aria-label="Amount in pounds" required /></span>
                <button className="ps-add-go" type="submit" aria-label="Add"><Plus size={20} aria-hidden="true" /></button>
              </form>
            )}
          </section>

          <section className="ps-card is-cost">
            <header className="ps-card-head">
              <h2><Receipt size={18} aria-hidden="true" /> Costs</h2>
              <span className="ps-card-total">{formatPounds(totals.cost_pence)}</span>
              {draft && (
                <form action={copyRecurring}>
                  {hidden}
                  <button className="button secondary small" type="submit"><Copy size={15} aria-hidden="true" /> Copy recurring</button>
                </form>
              )}
            </header>
            {lineList(costs.filter((l) => !l.standing_id), 'cost')}
            {costs.some((l) => l.standing_id) && (
              <>
                <h3 className="ps-sub">Fixed costs <small>added by the hub every month, on the same basis</small></h3>
                {lineList(costs.filter((l) => l.standing_id), 'cost')}
              </>
            )}
            {draft && (
              <form className="ps-add is-cost" action={addLine}>
                {hidden}
                <input type="hidden" name="kind" value="cost" />
                <select className="ps-add-cat" name="category" defaultValue="Staffing" aria-label="Cost category">
                  {COST_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input className="ps-add-desc" name="description" maxLength={160} placeholder="Description, e.g. Wages" aria-label="Cost description" required />
                <span className="ps-add-date"><CalendarDays size={16} aria-hidden="true" /><input name="line_date" type="date" aria-label="Date (optional)" /></span>
                <span className="ps-add-amount"><span aria-hidden="true">£</span><input name="amount" inputMode="decimal" placeholder="0.00" maxLength={20} aria-label="Amount in pounds" required /></span>
                <label className="ps-add-repeat" title="Recurring: copy it into next month"><input type="checkbox" name="recurring" /><Repeat size={16} aria-hidden="true" /><span className="visually-hidden">Recurring: copy it into next month</span></label>
                <button className="ps-add-go" type="submit" aria-label="Add"><Plus size={20} aria-hidden="true" /></button>
              </form>
            )}
            {costs.some((l) => !l.standing_id) && (
              <form className="ps-forward" action={copyCostsForward}>
                {hidden}
                <button className="button secondary small" type="submit">Copy these costs to {formatMonth(moveMonth(month, 1))} <ChevronRight size={15} aria-hidden="true" /></button>
                <span>Standing costs are added there by themselves.</span>
              </form>
            )}
          </section>
        </div>

        <aside className="ps-side">
          <section className="ps-window" aria-label="Profit share this month">
            <div className="ps-window-top">
              <span className="ps-window-eyebrow">School share · {formatMonth(month)}</span>
              <strong className="ps-window-share">{formatPounds(totals.school_share_pence)}</strong>
              <span className="ps-window-rate">
                {totals.school_share_bps == null ? 'Add the school’s percentage to work this out' : `${formatBps(totals.school_share_bps)} of ${formatPounds(totals.share_base_pence)}`}
              </span>
            </div>

            <dl className="ps-flow">
              <div className="is-income">
                <dt>Income</dt><dd>{formatPounds(totals.income_pence)}</dd>
                <meter value={totals.income_pence} min={0} max={scale} aria-hidden="true" />
              </div>
              <div className="is-cost">
                <dt>Costs</dt><dd>− {formatPounds(totals.cost_pence)}</dd>
                <meter value={totals.cost_pence} min={0} max={scale} aria-hidden="true" />
              </div>
              <div className={loss ? 'is-profit is-loss' : 'is-profit'}>
                <dt>{loss ? 'Loss' : 'Profit'}</dt><dd>{formatPounds(totals.profit_pence)}</dd>
                <meter value={Math.max(totals.profit_pence, 0)} min={0} max={scale} aria-hidden="true" />
              </div>
            </dl>
            <p className="ps-window-count">{totals.income_lines} income {totals.income_lines === 1 ? 'line' : 'lines'} · {totals.cost_lines} {totals.cost_lines === 1 ? 'cost' : 'costs'}</p>

            <div className="ps-window-step">
              {totals.status === 'draft' && (
                <>
                  {issues.length > 0 && <p className="ps-window-todo">{issues.join(' ')}</p>}
                  {issues.length === 0 && (
                    <form className="ps-window-form" action={markReady}>
                      {hidden}
                      <label className="checkbox"><input type="checkbox" name="confirmed" required /> Income and costs are complete and checked</label>
                      <button className="button ps-window-button" type="submit">Mark as ready</button>
                    </form>
                  )}
                </>
              )}

              {totals.status === 'ready' && (
                <>
                  <p>Marked ready {formatDateTime(row.ready_at)}.</p>
                  {row.ready_by === userId && (
                    <p className="ps-window-hint">If someone else in the club has finance access, they need to publish it: a second pair of eyes on every statement.</p>
                  )}
                  <form className="ps-window-form" action={publishMonth}>
                    {hidden}
                    {published && (
                      <label className="ps-window-field">
                        <span>What changed? (shown to the school)</span>
                        <textarea name="reason" maxLength={1000} minLength={5} required />
                      </label>
                    )}
                    <button className="button ps-window-button" type="submit">{published ? 'Publish revised statement' : 'Publish to the school'}</button>
                  </form>
                </>
              )}

              {totals.status === 'published' && current && (
                <Link className="button ps-window-button" href={`${base}/statements/${current.id}`}>View the statement (v{current.version})</Link>
              )}

              {totals.status !== 'draft' && (
                <form action={reopenMonth}>
                  {hidden}
                  <button className="ps-window-link" type="submit">
                    {totals.status === 'published' ? 'Reopen to amend' : 'Back to draft'}
                  </button>
                </form>
              )}
            </div>
          </section>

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
        </aside>
      </div>
    </HubShell>
  );
}
