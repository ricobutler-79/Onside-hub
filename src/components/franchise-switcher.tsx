import Link from 'next/link';
import { Check, FileText, Plus, Upload } from 'lucide-react';
import type { requireFinance } from '@/lib/auth';
import { formatMonth, formatPounds } from '@/lib/labels';
import { moveMonth } from '@/lib/profit-share';
import type { MsfLine } from '@/lib/types';

type Client = Awaited<ReturnType<typeof requireFinance>>['supabase'];
export type SwitcherSetting = { id: string; name: string; monthId: string | null; netPence: number | null };

/** A franchise's active settings for one month, each with its import (if any). */
export async function franchiseMonth(supabase: Client, orgId: string, franchiseId: string, month: string): Promise<SwitcherSetting[]> {
  const [settingsResult, linesResult] = await Promise.all([
    supabase.from('franchise_settings').select('id, name').eq('org_id', orgId).eq('franchise_id', franchiseId).eq('is_active', true).order('name'),
    supabase.from('msf_lines').select('setting_id, sales_month_id, sales_pence').eq('org_id', orgId).eq('franchise_id', franchiseId).eq('month', `${month}-01`),
  ]);
  const imported = new Map(((linesResult.data ?? []) as Pick<MsfLine, 'setting_id' | 'sales_month_id' | 'sales_pence'>[]).map((l) => [l.setting_id, l]));
  return ((settingsResult.data ?? []) as { id: string; name: string }[]).map((s) => ({
    id: s.id, name: s.name, monthId: imported.get(s.id)?.sales_month_id ?? null,
    netPence: imported.has(s.id) ? Number(imported.get(s.id)?.sales_pence) : null,
  }));
}

/**
 * Quick links across one franchise's month: every setting (open it, or import it if it's
 * missing), the month before and after, the franchise statement and "import another".
 * Shown on a setting's month and on its statement, so nobody has to go back to move on.
 */
export function FranchiseSwitcher({
  base, franchiseId, franchiseName, month, settings, currentSettingId, to = 'month',
}: {
  base: string;                       // /club/franchise
  franchiseId: string;
  franchiseName: string;
  month: string;                      // YYYY-MM
  settings: SwitcherSetting[];
  currentSettingId?: string;
  to?: 'month' | 'statement';         // where an imported setting's chip leads
}) {
  const done = settings.filter((s) => s.monthId).length;
  const next = settings.find((s) => !s.monthId);
  const importHref = (settingId?: string, m = month) =>
    `${base}/import?franchise=${franchiseId}${settingId ? `&setting=${settingId}` : ''}&month=${m}`;
  return (
    <nav className="switcher no-print" aria-label={`${franchiseName}, ${formatMonth(month)}`}>
      <div className="switcher-head">
        <strong>{franchiseName}</strong>
        <span>{formatMonth(month)} · {done} of {settings.length} imported</span>
        <span className="switcher-actions">
          {next && (
            <Link className="button accent small" href={importHref(next.id)}><Upload size={14} aria-hidden="true" /> Import {next.name}</Link>
          )}
          <Link className="button secondary small" href={importHref(undefined, moveMonth(month, 1))}><Plus size={14} aria-hidden="true" /> Import another month</Link>
          <Link className="button secondary small" href={`${base}/statement/${franchiseId}?month=${month}`}><FileText size={14} aria-hidden="true" /> Franchise statement</Link>
        </span>
      </div>
      <ul className="switcher-chips">
        {settings.map((s) => (
          <li key={s.id}>
            {s.monthId ? (
              <Link className={`switcher-chip is-done${s.id === currentSettingId ? ' is-on' : ''}`}
                href={`${base}/months/${s.monthId}${to === 'statement' ? '/statement' : ''}`}
                aria-current={s.id === currentSettingId ? 'page' : undefined}>
                <Check size={14} aria-hidden="true" /> {s.name} <small>{formatPounds(s.netPence)}</small>
              </Link>
            ) : (
              <Link className="switcher-chip is-missing" href={importHref(s.id)}>
                <Upload size={14} aria-hidden="true" /> {s.name} <small>Import</small>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
