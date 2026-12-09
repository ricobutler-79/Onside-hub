import Link from 'next/link';
import { CalendarDays, ChevronDown, FileText, Percent, Plus, Repeat, Send, Users, X } from 'lucide-react';
import { notFound } from 'next/navigation';
import { AutoSubmitMonth } from '@/components/auto-submit-month';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { env } from '@/lib/env';
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import {
  COST_CATEGORIES, amountBasisLabels, costVisibilityLabels, formatBps, incomeBasisLabels, lastMonth, lossRuleLabels, moveMonth, statusPill,
} from '@/lib/profit-share';
import { standingBasisLabels } from '@/lib/profit-weeks';
import type { ProfitAgreement, ProfitMonthTotals, ProfitRate, ProfitStandingCost, ProfitStatementRow, SchoolContact, Site } from '@/lib/types';
import {
  addContact, addRate, addStandingCost, deleteRate, openMonth, removeContact, removeStandingCost, saveAgreement, sendContactLink,
} from '../actions';

export const metadata = { title: 'Profit share agreement' };

export default async function ProfitSitePage({ params, searchParams }: PageProps<{ club: string; siteId: string }>) {
  const { club: slug, siteId } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const { data: siteRow } = await supabase.from('sites').select('id, name').eq('org_id', club.id).eq('id', siteId).maybeSingle();
  const site = siteRow as Pick<Site, 'id' | 'name'> | null;
  if (!site) notFound();

  const [agreementResult, ratesResult, contactsResult, monthsResult, statementsResult, standingResult] = await Promise.all([
    supabase.from('profit_agreements').select('*').eq('site_id', site.id).maybeSingle(),
    supabase.from('profit_rates').select('id, site_id, from_month, school_share_bps').eq('site_id', site.id).order('from_month', { ascending: false }),
    supabase.from('school_contacts').select('id, site_id, name, email, user_id').eq('site_id', site.id).order('name'),
    supabase.from('profit_month_totals').select('*').eq('site_id', site.id).order('month', { ascending: false }).limit(24),
    supabase.from('profit_statements')
      .select('id, site_id, month_id, month, version, school_share_pence, amendment_reason, published_at, superseded_at, withdrawn_at, withdrawn_reason')
      .eq('site_id', site.id).order('published_at', { ascending: false }).limit(50),
    supabase.from('profit_standing_costs').select('id, label, category, basis, amount_pence, rate_bps, from_month')
      .eq('site_id', site.id).order('created_at'),
  ]);
  const standing = (standingResult.data ?? []) as ProfitStandingCost[];
  const agreement = agreementResult.data as ProfitAgreement | null;
  const rates = (ratesResult.data ?? []) as ProfitRate[];
  const contacts = (contactsResult.data ?? []) as SchoolContact[];
  const months = (monthsResult.data ?? []) as ProfitMonthTotals[];
  const statements = (statementsResult.data ?? []) as ProfitStatementRow[];
  const base = `/${club.slug}/profit-share`;
  const currentRate = rates[0];
  const open = param(query.open);   // which set-up section to show open after saving
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      <input type="hidden" name="site_id" value={site.id} />
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share">
      <BackLink href={base}>Profit share</BackLink>
      <PageHeading eyebrow="Profit share" title={site.name}
        description={agreement ? `Agreement from ${formatMonth(agreement.starts_month)} · school share ${formatBps(rates[0]?.school_share_bps)}` : 'No agreement yet.'}>
        <Link className="button secondary" href={`${base}/${site.id}/weeks`}>Weekly sales</Link>
        <Link className="button secondary" href={`${base}/${site.id}/report`}>Report for governors</Link>
        <Link className="button secondary" href={`${base}/${site.id}/school-view`}>View as the school</Link>
        {agreement && (
          <form action={openMonth} className="month-jump">
            {hidden}
            <CalendarDays size={16} aria-hidden="true" />
            <AutoSubmitMonth id="open-month" name="month" defaultValue={lastMonth()} label="Open a month" />
            <button className="visually-hidden" type="submit">Open month</button>
          </form>
        )}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <Panel title="Months" description="Working figures. Only published statements are shared with the school.">
        {months.length === 0 ? (
          <p className="empty">No months yet.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Month</th><th>Status</th><th>Income</th><th>Costs</th><th>School share</th></tr></thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.id}>
                  <td><Link href={`${base}/${site.id}/${m.month.slice(0, 7)}`}>{formatMonth(m.month)}</Link></td>
                  <td><Pill tone={statusPill[m.status].tone}>{statusPill[m.status].label}</Pill></td>
                  <td>{formatPounds(m.income_pence)}</td>
                  <td>{formatPounds(m.cost_pence)}</td>
                  <td>{formatPounds(m.school_share_pence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <div className="setup">
        <details className="setup-item" open={open === 'rate' || (Boolean(agreement) && rates.length === 0)}>
          <summary>
            <span className="setup-icon"><Percent size={18} aria-hidden="true" /></span>
            <span className="setup-title">School share</span>
            <span className="setup-now">
              {currentRate ? <><strong>{formatBps(currentRate.school_share_bps)}</strong> from {formatMonth(currentRate.from_month)}</> : <em>Not set</em>}
            </span>
            <ChevronDown className="setup-chevron" size={18} aria-hidden="true" />
          </summary>
          <p className="setup-hint">Used for every month from its start month until you add a newer rate.</p>
          <ul className="setup-rows">
            {rates.map((r) => (
              <li key={r.id}>
                <span>From {formatMonth(r.from_month)}</span>
                <strong>{formatBps(r.school_share_bps)}</strong>
                <form action={deleteRate}>
                  {hidden}
                  <input type="hidden" name="rate_id" value={r.id} />
                  <button type="submit" aria-label={`Remove the rate from ${formatMonth(r.from_month)}`}><X size={16} aria-hidden="true" /></button>
                </form>
              </li>
            ))}
          </ul>
          <form className="setup-add cols-rate" action={addRate}>
            {hidden}
            <input name="from_month" type="month" defaultValue={rates.length === 0 ? agreement?.starts_month.slice(0, 7) : moveMonth(lastMonth(), 1)} aria-label="From month" required />
            <span className="setup-unit"><input name="percent" inputMode="decimal" placeholder="25" maxLength={6} aria-label="School share percentage" required /><span aria-hidden="true">%</span></span>
            <button className="setup-go" type="submit" aria-label="Add rate"><Plus size={20} aria-hidden="true" /></button>
          </form>
        </details>

        <details className="setup-item" open={open === 'standing'}>
          <summary>
            <span className="setup-icon"><Repeat size={18} aria-hidden="true" /></span>
            <span className="setup-title">Standing costs</span>
            <span className="setup-now">
              {standing.length === 0 ? <em>None</em> : standing.map((c) => (
                <span className="setup-chip" key={c.id}>{c.label} <strong>{c.basis === 'fixed' ? formatPounds(c.amount_pence) : formatBps(c.rate_bps)}</strong></span>
              ))}
            </span>
            <ChevronDown className="setup-chevron" size={18} aria-hidden="true" />
          </summary>
          <p className="setup-hint">Added to every draft month by the hub. A % of staff wages uses that month’s Staffing costs; a % of profit is taken after every other cost.</p>
          <ul className="setup-rows">
            {standing.map((c) => (
              <li key={c.id}>
                <span>{c.label}<small>{c.category} · from {formatMonth(c.from_month)}</small></span>
                <strong>
                  {c.basis === 'fixed' ? formatPounds(c.amount_pence) : formatBps(c.rate_bps)}
                  <small>{c.basis === 'fixed' ? 'each month' : c.basis === 'percent_of_staffing' ? 'of staff wages' : 'of profit'}</small>
                </strong>
                <form action={removeStandingCost}>
                  {hidden}
                  <input type="hidden" name="standing_id" value={c.id} />
                  <button type="submit" aria-label={`Remove ${c.label}`}><X size={16} aria-hidden="true" /></button>
                </form>
              </li>
            ))}
          </ul>
          <form className="setup-add cols-standing" action={addStandingCost}>
            {hidden}
            <input className="setup-wide" name="label" maxLength={80} placeholder="Name, e.g. Employer NI" aria-label="Name" required />
            <select name="category" defaultValue="Employer costs" aria-label="Category">
              {COST_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select name="basis" defaultValue="percent_of_staffing" aria-label="Worked out as">
              {Object.entries(standingBasisLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input name="from_month" type="month" defaultValue={agreement?.starts_month.slice(0, 7)} aria-label="From month" required />
            <input name="value" inputMode="decimal" maxLength={20} placeholder="£ or %" aria-label="Amount in pounds, or percentage" required />
            <button className="setup-go" type="submit" aria-label="Add standing cost"><Plus size={20} aria-hidden="true" /></button>
          </form>
        </details>

        <details className="setup-item" open={open === 'contacts'}>
          <summary>
            <span className="setup-icon"><Users size={18} aria-hidden="true" /></span>
            <span className="setup-title">School contacts</span>
            <span className="setup-now">
              {contacts.length === 0 ? <em>Nobody yet</em> : contacts.map((c) => <span className="setup-chip" key={c.id}>{c.name}</span>)}
            </span>
            <ChevronDown className="setup-chevron" size={18} aria-hidden="true" />
          </summary>
          <p className="setup-hint">Read-only. They sign in at <strong>{env.siteUrl.replace(/^https?:\/\//, '')}/schools</strong> with a link sent to their email, and see this site’s published statements{agreement?.share_drafts ? ', plus draft months for review, each marked as not confirmed' : ' only'}.</p>
          <ul className="setup-rows">
            {contacts.map((c) => (
              <li key={c.id}>
                <span>{c.name}<small>{c.email}</small></span>
                <form action={sendContactLink}>
                  {hidden}
                  <input type="hidden" name="contact_id" value={c.id} />
                  <button className="setup-text" type="submit"><Send size={14} aria-hidden="true" /> Send link</button>
                </form>
                <form action={removeContact}>
                  {hidden}
                  <input type="hidden" name="contact_id" value={c.id} />
                  <button type="submit" aria-label={`Remove ${c.name}`}><X size={16} aria-hidden="true" /></button>
                </form>
              </li>
            ))}
          </ul>
          <form className="setup-add cols-contact" action={addContact}>
            {hidden}
            <input name="name" maxLength={120} placeholder="Name, e.g. Head teacher" aria-label="Name" required />
            <input name="email" type="email" maxLength={254} placeholder="Email" aria-label="Email" required />
            <button className="setup-go" type="submit" aria-label="Add contact"><Plus size={20} aria-hidden="true" /></button>
          </form>
        </details>

        <details className="setup-item" open={open === 'agreement' || !agreement}>
          <summary>
            <span className="setup-icon"><FileText size={18} aria-hidden="true" /></span>
            <span className="setup-title">Agreement</span>
            <span className="setup-now">
              {agreement ? (
                <>
                  <span className="setup-chip">From {formatMonth(agreement.starts_month)}</span>
                  <span className="setup-chip">{incomeBasisLabels[agreement.income_basis]}</span>
                  <span className="setup-chip">{amountBasisLabels[agreement.amount_basis]}</span>
                </>
              ) : <em>Not set up</em>}
            </span>
            <ChevronDown className="setup-chevron" size={18} aria-hidden="true" />
          </summary>
          <p className="setup-hint">Changes apply to statements published from now on; earlier ones keep their terms.</p>
          <form className="setup-form" action={saveAgreement}>
            {hidden}
            <Field label="Starts">
              <input name="starts_month" type="month" defaultValue={agreement?.starts_month.slice(0, 7)} required />
            </Field>
            <Field label="Income basis">
              <select name="income_basis" defaultValue={agreement?.income_basis ?? 'received'}>
                {Object.entries(incomeBasisLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Figures are entered">
              <select name="amount_basis" defaultValue={agreement?.amount_basis ?? 'not_applicable'}>
                {Object.entries(amountBasisLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Costs on the statement">
              <select name="cost_visibility" defaultValue={agreement?.cost_visibility ?? 'category'}>
                {Object.entries(costVisibilityLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Loss-making months">
              <select name="loss_rule" defaultValue={agreement?.loss_rule ?? 'zero_school_share'}>
                {Object.entries(lossRuleLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <div className="setup-form-wide">
              <Field label="Agreed calculation (shown on statements)" hint="Optional, e.g. which costs are included">
                <textarea name="agreement_note" maxLength={2000} defaultValue={agreement?.agreement_note} />
              </Field>
            </div>
            <div className="setup-form-wide">
              <label className="checkbox">
                <input type="checkbox" name="share_drafts" defaultChecked={agreement?.share_drafts ?? false} />
                <span>Let the school review months before they are published. They are shown as drafts that are not confirmed.</span>
              </label>
            </div>
            <button className="button accent setup-form-wide" type="submit">{agreement ? 'Save agreement' : 'Create agreement'}</button>
          </form>
        </details>
      </div>

      {statements.length > 0 && (
        <Panel title="Published statements" description="Every version is kept. Withdrawn statements are hidden from the school.">
          <table className="table">
            <thead><tr><th>Month</th><th>Version</th><th>School share</th><th>Status</th></tr></thead>
            <tbody>
              {statements.map((s) => (
                <tr key={s.id}>
                  <td><Link href={`${base}/statements/${s.id}`}>{formatMonth(s.month)}</Link><small>Published {formatDate(s.published_at)}</small></td>
                  <td>v{s.version}</td>
                  <td>{formatPounds(s.school_share_pence)}</td>
                  <td>
                    {s.withdrawn_at ? <Pill tone="bad">Withdrawn</Pill>
                      : s.superseded_at ? <Pill>Replaced</Pill>
                      : <Pill tone="good">Current</Pill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </HubShell>
  );
}
