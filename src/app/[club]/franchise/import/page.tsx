import Link from 'next/link';
import { Building2, CalendarDays, Check, ChevronLeft, ChevronRight, School, Upload } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, PageHeading, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatMonth, formatPounds } from '@/lib/labels';
import { lastMonth, moveMonth } from '@/lib/profit-share';
import type { Franchise, FranchiseSetting, MsfLine } from '@/lib/types';
import { ImportForm } from './import-form';

export const metadata = { title: 'Import sales' };

/**
 * Import in three steps on one page: pick the franchise, pick the setting, paste.
 * Each tile shows what is already in for the month, so it's clear what's left to do.
 * The choices live in the address (?franchise=&setting=&month=), so links can land mid-way.
 */
export default async function ImportPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);

  const asked = param(query.month) ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : lastMonth();
  const [settingsResult, franchisesResult, linesResult] = await Promise.all([
    supabase.from('franchise_settings').select('id, name, franchise_id').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('franchises').select('id, name').eq('org_id', club.id).eq('is_active', true).order('name'),
    supabase.from('msf_lines').select('setting_id, sales_month_id, sales_pence').eq('org_id', club.id).eq('month', `${month}-01`),
  ]);
  const franchises = (franchisesResult.data ?? []) as Pick<Franchise, 'id' | 'name'>[];
  const settings = (settingsResult.data ?? []) as Pick<FranchiseSetting, 'id' | 'name' | 'franchise_id'>[];
  const imported = new Map(((linesResult.data ?? []) as Pick<MsfLine, 'setting_id' | 'sales_month_id' | 'sales_pence'>[]).map((l) => [l.setting_id, l]));

  // A setting in the address also picks its franchise; a franchise with one setting picks that setting.
  const askedSetting = settings.find((s) => s.id === param(query.setting));
  const franchise = franchises.find((f) => f.id === (askedSetting?.franchise_id ?? param(query.franchise)));
  const inFranchise = franchise ? settings.filter((s) => s.franchise_id === franchise.id) : [];
  const setting = askedSetting && askedSetting.franchise_id === franchise?.id ? askedSetting : inFranchise.length === 1 ? inFranchise[0] : undefined;

  const base = `/${club.slug}/franchise`;
  const href = (next: { franchise?: string | undefined; setting?: string | undefined; month?: string | undefined }) => {
    const q = new URLSearchParams({ month: next.month ?? month });
    if (next.franchise) q.set('franchise', next.franchise);
    if (next.setting) q.set('setting', next.setting);
    return `${base}/import?${q}`;
  };
  const here = { franchise: franchise?.id, setting: setting?.id };
  const already = setting ? imported.get(setting.id) : undefined;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="franchise">
      <BackLink href={`${base}?month=${month}`}>Franchises</BackLink>
      <PageHeading tone="neutral" eyebrow="Finance" title={`Import sales · ${formatMonth(month)}`}
        description="Choose the franchise, then the setting, then paste. The management fee is charged on net income: payments in, minus refunds." />

      <div className="imp-month">
        <Link className="imp-month-step" href={href({ ...here, month: moveMonth(month, -1) })} aria-label={`Previous month, ${formatMonth(moveMonth(month, -1))}`} scroll={false}>
          <ChevronLeft size={20} aria-hidden="true" />
        </Link>
        <div>
          <span><CalendarDays size={14} aria-hidden="true" /> Month you are importing</span>
          <strong>{formatMonth(month)}</strong>
        </div>
        <Link className="imp-month-step" href={href({ ...here, month: moveMonth(month, 1) })} aria-label={`Next month, ${formatMonth(moveMonth(month, 1))}`} scroll={false}>
          <ChevronRight size={20} aria-hidden="true" />
        </Link>
        <p>Ticks below show what is already in for this month. The rows you paste must be dated in {formatMonth(month)}.</p>
      </div>

      {franchises.length === 0 || settings.length === 0 ? (
        <p className="empty">Add franchises and settings first, under Rates &amp; settings.</p>
      ) : (
        <>
          <section className="imp-step">
            <h2 className="imp-step-title"><span>1</span> Franchise</h2>
            <ul className="pick-tiles">
              {franchises.map((f) => {
                const own = settings.filter((s) => s.franchise_id === f.id);
                const done = own.filter((s) => imported.has(s.id)).length;
                const state = own.length === 0 ? 'is-empty' : done === own.length ? 'is-done' : '';
                return (
                  <li key={f.id}>
                    <Link className={`pick-tile ${state}${f.id === franchise?.id ? ' is-on' : ''}`} href={href({ franchise: f.id })}
                      aria-current={f.id === franchise?.id ? 'true' : undefined} scroll={false}>
                      <span className="pick-tile-icon"><Building2 size={20} aria-hidden="true" /></span>
                      <strong>{f.name}</strong>
                      <small>{own.length === 0 ? 'No settings yet' : `${done} of ${own.length} imported`}</small>
                      {own.length > 0 && <meter min={0} max={own.length} value={done} aria-hidden="true" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          {franchise && (
            <section className="imp-step">
              <h2 className="imp-step-title"><span>2</span> Setting in {franchise.name}</h2>
              {inFranchise.length === 0 ? (
                <p className="empty">This franchise has no settings yet. Add one under <Link href={`${base}/settings`}>Rates &amp; settings</Link>.</p>
              ) : (
                <ul className="pick-tiles">
                  {inFranchise.map((s) => {
                    const line = imported.get(s.id);
                    return (
                      <li key={s.id}>
                        <Link className={`pick-tile ${line ? 'is-done' : ''}${s.id === setting?.id ? ' is-on' : ''}`} href={href({ franchise: franchise.id, setting: s.id })}
                          aria-current={s.id === setting?.id ? 'true' : undefined} scroll={false}>
                          <span className="pick-tile-icon">{line ? <Check size={20} aria-hidden="true" /> : <School size={20} aria-hidden="true" />}</span>
                          <strong>{s.name}</strong>
                          <small>{line ? `Imported · ${formatPounds(line.sales_pence)} net` : 'Not imported yet'}</small>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {franchise && setting && (
            <section className="imp-step">
              <h2 className="imp-step-title"><span>3</span> Paste {formatMonth(month)} sales for {setting.name}</h2>
              <div className="panel">
                {already && (
                  <p className="callout warn imp-step-note">
                    {formatMonth(month)} is already imported for {setting.name}.{' '}
                    <Link href={`${base}/months/${already.sales_month_id}`}>Open it</Link>, or tick “Replace” below to import it again.
                  </p>
                )}
                <ImportForm key={`${setting.id}${month}`} club={club.slug} settingId={setting.id} month={month} monthLabel={formatMonth(month)} />
              </div>
            </section>
          )}
          {!franchise && <p className="imp-step-hint"><Upload size={16} aria-hidden="true" /> Pick a franchise to see its settings.</p>}
          {franchise && !setting && inFranchise.length > 0 && <p className="imp-step-hint"><Upload size={16} aria-hidden="true" /> Pick a setting to paste its sales.</p>}
        </>
      )}
    </HubShell>
  );
}
