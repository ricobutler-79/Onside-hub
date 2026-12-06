import Link from 'next/link';
import { ChevronRight, Download, FileText, Settings2, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, PageHeading, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatMonth, formatPounds } from '@/lib/labels';
import type { Franchise, FranchiseSetting, MsfLine } from '@/lib/types';

export const metadata = { title: 'Franchises' };

/** Income before refunds: for one-export months the database's sales are already net. */
const incomeOf = (l: MsfLine) => Number(l.sales_pence) + (l.basis === 'ledger' ? Number(l.refund_pence) : 0);
const refundsOf = (l: MsfLine) => (l.basis === 'ledger' ? Number(l.refund_pence) : 0);
const sum = (lines: MsfLine[], f: (l: MsfLine) => number) => lines.reduce((n, l) => n + f(l), 0);
const feeOf = (lines: MsfLine[]) => (lines.some((l) => l.fee_pence == null) ? null : sum(lines, (l) => Number(l.fee_pence)));
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f-]{36}$/i;

/**
 * Franchise dashboard: income, refunds, net income and MSF for any franchise,
 * setting and month (or all of them), and every setting's statement for the month.
 * All money figures come from msf_lines.
 */
export default async function FranchisePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const [franchisesResult, settingsResult, monthsResult] = await Promise.all([
    supabase.from('franchises').select('id, name').eq('org_id', club.id).order('name'),
    supabase.from('franchise_settings').select('id, franchise_id, name, is_active').eq('org_id', club.id).order('name'),
    supabase.from('sales_months').select('month').eq('org_id', club.id).order('month', { ascending: false }).limit(2000),
  ]);
  const franchises = (franchisesResult.data ?? []) as Pick<Franchise, 'id' | 'name'>[];
  const settings = (settingsResult.data ?? []) as Pick<FranchiseSetting, 'id' | 'franchise_id' | 'name' | 'is_active'>[];
  const months = [...new Set(((monthsResult.data ?? []) as { month: string }[]).map((m) => m.month.slice(0, 7)))];

  // Filters from the address bar; anything unrecognised falls back to "all".
  const franchiseId = franchises.find((f) => f.id === param(query.franchise))?.id ?? '';
  const settingParam = param(query.setting) ?? '';
  const settingId = settings.find((s) => s.id === settingParam && (!franchiseId || s.franchise_id === franchiseId))?.id ?? '';
  const monthParam = param(query.month) ?? '';
  const month = monthParam === 'all' ? 'all' : MONTH.test(monthParam) ? monthParam : (months[0] ?? 'all');

  let request = supabase.from('msf_lines').select('*').eq('org_id', club.id).order('month', { ascending: false }).limit(5000);
  if (franchiseId) request = request.eq('franchise_id', franchiseId);
  if (settingId) request = request.eq('setting_id', settingId);
  if (month !== 'all') request = request.eq('month', `${month}-01`);
  const { data } = await request;
  const lines = ((data ?? []) as MsfLine[]).sort((a, b) =>
    b.month.localeCompare(a.month) || a.franchise_name.localeCompare(b.franchise_name) || a.setting_name.localeCompare(b.setting_name));

  const income = sum(lines, incomeOf);
  const refunds = sum(lines, refundsOf);
  const net = sum(lines, (l) => Number(l.sales_pence));
  const fee = feeOf(lines);

  // Month by month, when more than one month is shown.
  const byMonth = [...lines.reduce((map, l) => map.set(l.month.slice(0, 7), [...(map.get(l.month.slice(0, 7)) ?? []), l]), new Map<string, MsfLine[]>())]
    .map(([m, ls]) => ({ month: m, net: sum(ls, (l) => Number(l.sales_pence)), fee: feeOf(ls), settings: ls.length }));
  const maxNet = Math.max(1, ...byMonth.map((m) => m.net));

  // Settings still to import, for a single month.
  const inScope = settings.filter((s) => s.is_active && (!franchiseId || s.franchise_id === franchiseId) && (!settingId || s.id === settingId));
  const imported = new Set(lines.map((l) => l.setting_id));
  const missing = month === 'all' ? [] : inScope.filter((s) => !imported.has(s.id));

  const base = `/${club.slug}/franchise`;
  const filterHref = (changes: Record<string, string>) => {
    const next = new URLSearchParams({ month, ...(franchiseId ? { franchise: franchiseId } : {}), ...(settingId ? { setting: settingId } : {}), ...changes });
    for (const [k, v] of [...next.entries()]) if (!v) next.delete(k);
    return `?${next}`;
  };
  const scopeLabel = [
    franchiseId ? franchises.find((f) => f.id === franchiseId)?.name : 'All franchises',
    settingId ? settings.find((s) => s.id === settingId)?.name : null,
    month === 'all' ? 'all months' : formatMonth(month),
  ].filter(Boolean).join(' · ');

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <PageHeading tone="neutral" eyebrow="Finance" title="Franchises">
        <Link className="button secondary" href={`${base}/import${month !== 'all' ? `?month=${month}` : ''}`}><Upload size={16} aria-hidden="true" /> Import</Link>
        <Link className="button secondary" href={`${base}/directory`}><Settings2 size={16} aria-hidden="true" /> Rates &amp; settings</Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <form className="fd-filters" method="get">
        <label className="field">
          <span>Franchise</span>
          <select name="franchise" defaultValue={franchiseId}>
            <option value="">All franchises</option>
            {franchises.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Setting</span>
          <select name="setting" defaultValue={settingId}>
            <option value="">All settings</option>
            {settings.filter((s) => !franchiseId || s.franchise_id === franchiseId).map((s) => (
              <option key={s.id} value={s.id}>{s.name}{franchiseId ? '' : ` (${franchises.find((f) => f.id === s.franchise_id)?.name ?? ''})`}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Month</span>
          <select name="month" defaultValue={month}>
            <option value="all">All months</option>
            {months.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
            {month !== 'all' && !months.includes(month) && <option value={month}>{formatMonth(month)}</option>}
          </select>
        </label>
        <button className="button accent" type="submit">Show</button>
      </form>

      <p className="fd-scope">{scopeLabel}</p>
      <section className="msf-sums fd-tiles" aria-label="Totals">
        <div><span>Income</span><strong>{formatPounds(income)}</strong></div>
        <div className="is-minus"><span>Refunds</span><strong>−{formatPounds(refunds)}</strong></div>
        <div className="is-net"><span>Net income</span><strong>{formatPounds(net)}</strong></div>
        <div className="is-fee"><span>MSF due</span><strong>{formatPounds(fee)}</strong>{fee == null && <small>A rate is missing</small>}</div>
      </section>

      {missing.length > 0 && (
        <details className="fd-missing">
          <summary>{missing.length} setting{missing.length === 1 ? '' : 's'} not imported for {formatMonth(month)}</summary>
          <ul>
            {missing.map((s) => (
              <li key={s.id}>
                <span>{s.name}</span>
                <Link className="button secondary small" href={`${base}/import?month=${month}&setting=${s.id}`}>Import</Link>
              </li>
            ))}
          </ul>
        </details>
      )}

      {byMonth.length > 1 && (
        <section className="panel fd-trend" aria-label="Month by month">
          <div className="panel-head"><div><h2>Month by month</h2><p>Net income and MSF. Tap a month to see it.</p></div></div>
          <ul>
            {byMonth.map((m) => (
              <li key={m.month}>
                <Link href={filterHref({ month: m.month })}>
                  <span className="fd-trend-month">{formatMonth(m.month)}</span>
                  <span className="fd-trend-bar" aria-hidden="true"><meter min={0} max={maxNet} value={m.net} /></span>
                  <span className="fd-trend-net">{formatPounds(m.net)}</span>
                  <span className="fd-trend-fee">{formatPounds(m.fee)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Statements</h2>
            <p>{lines.length === 0 ? 'Nothing imported for this choice yet.' : 'One per setting per month. Tap to open the statement.'}</p>
          </div>
          <div className="button-row">
            {franchiseId && month !== 'all' && lines.length > 0 && (
              <Link className="button accent small" href={`${base}/statement/${franchiseId}?month=${month}`}>
                <FileText size={14} aria-hidden="true" /> Franchise statement
              </Link>
            )}
            {month !== 'all' && lines.length > 0 && (
              <a className="button secondary small" href={`${base}/export?month=${month}`}><Download size={14} aria-hidden="true" /> CSV</a>
            )}
          </div>
        </div>
        {lines.length > 0 && (
          <ul className="fd-list">
            {lines.map((l) => (
              <li key={l.sales_month_id}>
                <Link href={`${base}/months/${l.sales_month_id}`}>
                  <span className="fd-who">
                    <strong>{l.setting_name}</strong>
                    <small>
                      {l.franchise_name}{month === 'all' ? ` · ${formatMonth(l.month.slice(0, 7))}` : ''} · {l.order_count} orders
                      {l.excluded_count > 0 ? ` · ${l.excluded_count} left out` : ''}
                    </small>
                  </span>
                  <span className="fd-fig"><small>Income</small>{formatPounds(incomeOf(l))}</span>
                  <span className="fd-fig is-minus"><small>Refunds</small>{refundsOf(l) ? `−${formatPounds(refundsOf(l))}` : '—'}</span>
                  <span className="fd-fig"><small>Net</small>{formatPounds(l.sales_pence)}</span>
                  <span className="fd-fig is-fee">
                    <small>MSF{l.msf_exempt ? '' : l.rate_percent == null ? '' : ` ${l.rate_percent}%`}</small>
                    {l.msf_exempt ? <Pill>Exempt</Pill> : l.rate_percent == null ? <Pill tone="bad">No rate</Pill> : formatPounds(l.fee_pence)}
                  </span>
                  <ChevronRight className="fd-go" size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </HubShell>
  );
}
