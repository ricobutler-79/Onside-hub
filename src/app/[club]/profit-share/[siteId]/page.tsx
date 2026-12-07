import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { notFound } from 'next/navigation';
import { AutoSubmitMonth } from '@/components/auto-submit-month';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import {
  COST_CATEGORIES, amountBasisLabels, costVisibilityLabels, formatBps, incomeBasisLabels, lastMonth, lossRuleLabels, statusPill,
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

      <div className="grid-sidebar">
        <div>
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

          <Panel title="Standing costs"
            description="Added to every draft month from the month you choose, before profit share is worked out. Employer NI and pension are a percentage of that month’s Staffing costs; corporation tax is a percentage of the profit left after every other cost.">
            {standing.length > 0 && (
              <table className="table">
                <tbody>
                  {standing.map((c) => (
                    <tr key={c.id}>
                      <td>{c.label}<small>{c.category} · from {formatMonth(c.from_month)}</small></td>
                      <td>
                        <strong>{c.basis === 'fixed' ? formatPounds(c.amount_pence) : formatBps(c.rate_bps)}</strong>
                        <small>{c.basis === 'fixed' ? 'each month' : c.basis === 'percent_of_staffing' ? 'of staff wages' : 'of profit'}</small>
                      </td>
                      <td>
                        <form action={removeStandingCost}>
                          {hidden}
                          <input type="hidden" name="standing_id" value={c.id} />
                          <button className="button secondary small" type="submit" aria-label={`Remove ${c.label}`}>Remove</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form className="form panel-body" action={addStandingCost}>
              {hidden}
              <div className="form-row">
                <Field label="Name"><input name="label" maxLength={80} placeholder="Employer NI" required /></Field>
                <Field label="Category">
                  <select name="category" defaultValue="Employer costs">
                    {COST_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </Field>
              </div>
              <div className="form-row three">
                <Field label="Worked out as">
                  <select name="basis" defaultValue="percent_of_staffing">
                    {Object.entries(standingBasisLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
                <Field label="From"><input name="from_month" type="month" defaultValue={agreement?.starts_month.slice(0, 7)} required /></Field>
                <Field label="£ or %"><input name="value" inputMode="decimal" maxLength={20} placeholder="15" required /></Field>
              </div>
              <button className="button secondary small" type="submit">Add standing cost</button>
            </form>
          </Panel>

          <Panel title="Published statements" description="Every version is kept. Withdrawn statements are hidden from the school.">
            {statements.length === 0 ? (
              <p className="empty">Nothing published yet.</p>
            ) : (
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
            )}
          </Panel>

          <Panel title="Agreement" description="Changes apply to statements published from now on; earlier ones keep their terms.">
            <form className="form panel-body" action={saveAgreement}>
              {hidden}
              <div className="form-row">
                <Field label="Agreement starts">
                  <input name="starts_month" type="month" defaultValue={agreement?.starts_month.slice(0, 7)} required />
                </Field>
                <Field label="Income basis">
                  <select name="income_basis" defaultValue={agreement?.income_basis ?? 'received'}>
                    {Object.entries(incomeBasisLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
              </div>
              <div className="form-row">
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
              </div>
              <Field label="Loss-making months">
                <select name="loss_rule" defaultValue={agreement?.loss_rule ?? 'zero_school_share'}>
                  {Object.entries(lossRuleLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
              <Field label="Agreed calculation (shown on statements)" hint="Optional, e.g. which costs are included">
                <textarea name="agreement_note" maxLength={2000} defaultValue={agreement?.agreement_note} />
              </Field>
              <button className="button primary" type="submit">{agreement ? 'Save agreement' : 'Create agreement'}</button>
            </form>
          </Panel>
        </div>

        <div>
          <Panel title="School share rate" description="The rate in force on a month is used for that month.">
            {rates.length > 0 && (
              <table className="table">
                <tbody>
                  {rates.map((r) => (
                    <tr key={r.id}>
                      <td>From {formatMonth(r.from_month)}</td>
                      <td><strong>{formatBps(r.school_share_bps)}</strong></td>
                      <td>
                        <form action={deleteRate}>
                          {hidden}
                          <input type="hidden" name="rate_id" value={r.id} />
                          <button className="button secondary small" type="submit">Remove</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form className="form panel-body" action={addRate}>
              {hidden}
              <div className="form-row">
                <Field label="From"><input name="from_month" type="month" required /></Field>
                <Field label="School share %"><input name="percent" inputMode="decimal" placeholder="25" maxLength={6} required /></Field>
              </div>
              <button className="button secondary small" type="submit">Add rate</button>
            </form>
          </Panel>

          <Panel title="School contacts" description="They sign in to the Onside portal with an emailed link and see published statements only.">
            {contacts.length > 0 && (
              <table className="table">
                <tbody>
                  {contacts.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name}<small>{c.email}</small></td>
                      <td>
                        <div className="button-row">
                          <form action={sendContactLink}>
                            {hidden}
                            <input type="hidden" name="contact_id" value={c.id} />
                            <button className="button secondary small" type="submit">Send sign-in link</button>
                          </form>
                          <form action={removeContact}>
                            {hidden}
                            <input type="hidden" name="contact_id" value={c.id} />
                            <button className="button secondary small" type="submit">Remove</button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form className="form panel-body" action={addContact}>
              {hidden}
              <Field label="Name"><input name="name" maxLength={120} placeholder="Head teacher" required /></Field>
              <Field label="Email"><input name="email" type="email" maxLength={254} required /></Field>
              <button className="button secondary small" type="submit">Add contact</button>
            </form>
          </Panel>
        </div>
      </div>
    </HubShell>
  );
}
