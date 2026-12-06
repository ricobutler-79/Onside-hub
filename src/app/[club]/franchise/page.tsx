import Link from 'next/link';
import { ChevronLeft, ChevronRight, Download, Settings2, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import { moveMonth } from '@/lib/profit-share';
import type { FranchiseSetting, MsfLine } from '@/lib/types';

export const metadata = { title: 'Franchises' };

function previousMonth(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}

export default async function FranchisePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const requested = param(query.month);
  const month = requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : previousMonth();

  const [linesResult, settingsResult] = await Promise.all([
    supabase.from('msf_lines').select('*').eq('org_id', club.id).eq('month', `${month}-01`),
    supabase.from('franchise_settings').select('id, franchise_id, name, is_active').eq('org_id', club.id).eq('is_active', true),
  ]);
  const lines = (linesResult.data ?? []) as MsfLine[];
  const settings = (settingsResult.data ?? []) as Pick<FranchiseSetting, 'id' | 'franchise_id' | 'name'>[];
  const imported = new Set(lines.map((l) => l.setting_id));
  const missing = settings.filter((s) => !imported.has(s.id));

  // Group the month's settings by franchise.
  const byFranchise = new Map<string, { name: string; lines: MsfLine[] }>();
  for (const line of lines) {
    const group = byFranchise.get(line.franchise_id) ?? { name: line.franchise_name, lines: [] };
    group.lines.push(line);
    byFranchise.set(line.franchise_id, group);
  }
  const groups = [...byFranchise.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  const totalSales = lines.reduce((n, l) => n + Number(l.sales_pence), 0);
  const fees = lines.map((l) => l.fee_pence);
  const totalFee = fees.some((f) => f == null) ? null : fees.reduce<number>((n, f) => n + Number(f), 0);
  const base = `/${club.slug}/franchise`;
  const tab = param(query.tab) === 'missing' && missing.length > 0 ? 'missing' : 'fees';
  const only = groups.find(([id]) => id === param(query.franchise))?.[0];
  const shownGroups = only ? groups.filter(([id]) => id === only) : groups;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <PageHeading
        tone="neutral"
        eyebrow="Finance"
        title={`Franchises · ${formatMonth(month)}`}
        description="Sales from the booking website and the management service fee (MSF) due for each setting."
      >
        <Link className="button secondary" href={`?month=${moveMonth(month, -1)}`} aria-label="Previous month"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`?month=${moveMonth(month, 1)}`} aria-label="Next month"><ChevronRight size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`${base}/import?month=${month}`}><Upload size={16} aria-hidden="true" /> Import</Link>
        <a className="button secondary" href={`${base}/export?month=${month}`}><Download size={16} aria-hidden="true" /> CSV</a>
        <Link className="button secondary" href={`${base}/directory`}><Settings2 size={16} aria-hidden="true" /> Rates &amp; settings</Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="stat-row spaced">
        <div className="stat"><span>MSF due</span><strong>{formatPounds(totalFee)}</strong>{totalFee == null && <small>A rate is missing</small>}</div>
        <div className="stat"><span>Sales</span><strong>{formatPounds(totalSales)}</strong></div>
        <div className="stat"><span>Franchises with sales</span><strong>{groups.length}</strong></div>
        <div className="stat">
          <span>Settings imported</span>
          <strong>{imported.size} of {settings.length}</strong>
          {missing.length > 0 && <small><Link href={`?month=${month}&tab=missing`}>{missing.length} still to import</Link></small>}
        </div>
      </div>

      {groups.length > 0 && (
        <nav className="tabs" aria-label="Franchise sections">
          <Link className="tab" href={`?month=${month}`} aria-current={tab === 'fees' ? 'page' : undefined}>
            Fees by franchise <span className="tab-count">{groups.length}</span>
          </Link>
          {missing.length > 0 && (
            <Link className="tab" href={`?month=${month}&tab=missing`} aria-current={tab === 'missing' ? 'page' : undefined}>
              Not imported yet <span className="tab-count is-alert">{missing.length}</span>
            </Link>
          )}
        </nav>
      )}

      {tab === 'fees' && groups.length > 1 && (
        <div className="chips scroll spaced" role="group" aria-label="Show one franchise">
          <Link className="chip" href={`?month=${month}`} aria-current={!only ? 'true' : undefined}>All franchises</Link>
          {groups.map(([id, group]) => (
            <Link key={id} className="chip" href={`?month=${month}&franchise=${id}`} aria-current={only === id ? 'true' : undefined}>{group.name}</Link>
          ))}
        </div>
      )}

      {groups.length === 0 && (
        <Panel title="Nothing imported for this month">
          <p className="empty">
            Import each setting’s orders and transactions from the booking website.{' '}
            <Link href={`${base}/import?month=${month}`}>Import a month</Link> ·{' '}
            <Link href={`${base}/directory`}>Franchises and settings</Link>
          </p>
        </Panel>
      )}

      {tab === 'fees' && shownGroups.map(([franchiseId, group]) => {
        const fee = group.lines.some((l) => l.fee_pence == null)
          ? null
          : group.lines.reduce((n, l) => n + Number(l.fee_pence), 0);
        return (
          <Panel
            key={franchiseId}
            title={group.name}
            description={`MSF ${formatPounds(fee)}`}
            actions={
              <Link className="button accent small" href={`${base}/statement/${franchiseId}?month=${month}`}>
                Statement
              </Link>
            }
          >
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr><th>Setting</th><th>Sales</th><th>Refunds (evidence)</th><th>Rate</th><th>MSF</th></tr>
                </thead>
                <tbody>
                  {group.lines.sort((a, b) => a.setting_name.localeCompare(b.setting_name)).map((l) => (
                    <tr key={l.sales_month_id}>
                      <td>
                        <Link href={`${base}/months/${l.sales_month_id}`}>{l.setting_name}</Link>
                        <small>
                          {l.order_count} orders{l.through && ` · to ${formatDate(l.through)}`}
                          {l.excluded_count > 0 && ` · ${l.excluded_count} left out`}
                        </small>
                      </td>
                      <td>{formatPounds(l.sales_pence)}</td>
                      <td>{l.refund_count ? `${formatPounds(l.refund_pence)} (${l.refund_count})` : '—'}</td>
                      <td>{l.msf_exempt ? <Pill>Exempt</Pill> : l.rate_percent == null ? <Pill tone="bad">No rate</Pill> : `${l.rate_percent}%${l.rate_source === 'setting' ? ' (own)' : ''}`}</td>
                      <td><strong>{formatPounds(l.fee_pence)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        );
      })}

      {tab === 'missing' && groups.length > 0 && (
        <Panel title="Not imported yet">
          <table className="table">
            <tbody>
              {missing.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td><Link className="button secondary small" href={`${base}/import?month=${month}&setting=${s.id}`}>Import</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <p className="small muted">
        Sales are the order totals shown on the booking website, which already reflect refunds. Refunds are listed as
        evidence and are not taken off again. <Link href={`${base}/directory`}>Franchises, rates and settings</Link>
      </p>
    </HubShell>
  );
}
