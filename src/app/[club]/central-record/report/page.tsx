import Link from 'next/link';
import { Download, FileCheck2 } from 'lucide-react';
import { BackLink, Field, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { HubShell } from '@/components/hub-shell';
import { PrintButton } from '@/components/print-button';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { recordChecks, type RecordCheck } from '@/lib/central-record';
import { formatDate, formatDateTime, scrPurposeLabels, workAreaLabels } from '@/lib/labels';
import type { CentralRecordRow } from '@/lib/types';

export const metadata = { title: 'Single central record' };

type Qualification = {
  person_id: string; category: string | null; title: string; level: string | null;
  completed_on: string | null; expires_on: string | null; no_expiry: boolean;
};
type ExportRow = { id: string; purpose: string; setting: string | null; format: string; people_count: number; exported_at: string };

const mark = (c: RecordCheck) =>
  c.status === 'verified' ? '✓' : c.status === 'not_required' ? 'N/A' : c.status === 'needs_action' ? '✗' : '…';
const shortDate = (d: string) =>
  new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/London' })
    .format(new Date(`${d}T12:00:00Z`));
/** The part of an email before the @, so the printed record stays readable. */
const who = (email: string | null) => (email ? email.split('@')[0] : null);

/**
 * The single central record as a formal document, to show Ofsted, a school, the
 * local authority or LADO. Choosing who it's for comes first, and producing it is
 * logged (log_central_record_export). For a school, only staff at that setting
 * are included and home addresses and dates of birth are left out.
 */
export default async function CentralRecordReportPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const purposeParam = param(query.for);
  const purpose = purposeParam && purposeParam in scrPurposeLabels ? purposeParam : null;
  const setting = (param(query.setting) ?? '').slice(0, 120).trim();
  const schoolWithoutSetting = purpose === 'school' && !setting;
  const produce = Boolean(purpose) && !schoolWithoutSetting;
  const personal = purpose !== 'school';

  const [recordResult, qualificationsResult, exemptionsResult, exportsResult] = await Promise.all([
    supabase.from('central_record').select('*').eq('org_id', club.id).eq('status', 'active')
      .order('last_name').order('first_name'),
    supabase.from('qualifications').select('person_id, category, title, level, completed_on, expires_on, no_expiry')
      .eq('org_id', club.id),
    supabase.from('passport_exemptions').select('person_id, item').eq('org_id', club.id),
    supabase.from('central_record_exports').select('id, purpose, setting, format, people_count, exported_at')
      .eq('org_id', club.id).order('exported_at', { ascending: false }).limit(10),
  ]);
  const everyone = (recordResult.data ?? []) as CentralRecordRow[];
  const settings = [...new Set(everyone.map((r) => r.setting).filter((v): v is string => Boolean(v)))].sort();
  const qualifications = (qualificationsResult.data ?? []) as Qualification[];
  const exemptions = (exemptionsResult.data ?? []) as { person_id: string; item: string }[];
  const today = new Date().toISOString().slice(0, 10);

  const rows = everyone
    .filter((r) => !setting || r.setting === setting)
    .map((r) => ({
      r,
      checks: recordChecks(
        r,
        qualifications.filter((q) => q.person_id === r.person_id),
        exemptions.filter((e) => e.person_id === r.person_id).map((e) => e.item),
        today,
        formatDate,
      ),
    }));

  let logged = true;
  if (produce) {
    const { error } = await supabase.rpc('log_central_record_export', {
      p_org: club.id, p_purpose: purpose, p_setting: setting || null, p_format: 'report', p_count: rows.length,
    });
    logged = !error;
  }
  const recent = (exportsResult.data ?? []) as ExportRow[];
  const csvHref = `/${club.slug}/central-record/export?${new URLSearchParams({ for: purpose ?? 'internal', ...(setting ? { setting } : {}) })}`;
  const startReady = rows.filter(({ checks }) => checks.slice(0, 3).every((c) => c.status === 'verified')).length;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="central-record">
      <div className="no-print">
        <BackLink href={`/${club.slug}/central-record`}>Central record</BackLink>
        <PageHeading eyebrow="Compliance" title="Show the single central record" />
        <Panel title="Who is it for?" description="Producing the record is logged, so you can always show what was shared and with whom.">
          <form className="form panel-body" method="get">
            <div className="form-row">
              <Field label="Prepared for">
                <select name="for" defaultValue={purpose ?? ''} required>
                  <option value="" disabled>Choose…</option>
                  {Object.entries(scrPurposeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
              <Field label="Staff" hint="For a school, choose their setting: they only see their own staff.">
                <select name="setting" defaultValue={setting}>
                  <option value="">Everyone ({everyone.length})</option>
                  {settings.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
            </div>
            {schoolWithoutSetting && (
              <div className="flash error" role="alert"><span>Choose the school’s setting, so they only see the staff who work with them.</span></div>
            )}
            <div className="button-row">
              <button className="button accent" type="submit"><FileCheck2 size={16} aria-hidden="true" /> Produce the record</button>
              {produce && <PrintButton label="Print or save as PDF" />}
              {produce && (
                <Link className="button secondary small" href={csvHref} prefetch={false}>
                  <Download size={14} aria-hidden="true" /> Spreadsheet (CSV)
                </Link>
              )}
            </div>
            {!logged && <p className="small muted">This copy couldn’t be logged. Please try again before sharing it.</p>}
          </form>
          {recent.length > 0 && (
            <div className="panel-body">
              <p className="small muted">Recently produced</p>
              <ul className="scr-recent">
                {recent.map((e) => (
                  <li key={e.id}>
                    {formatDateTime(e.exported_at)} · {scrPurposeLabels[e.purpose] ?? e.purpose}
                    {e.setting ? ` · ${e.setting}` : ''} · {e.people_count} staff{e.format === 'csv' ? ' · spreadsheet' : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>

      {produce && logged && (
        <article className="scr-doc">
          <header className="scr-doc-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/onside-coaching.png" alt="Onside Coaching" width={2048} height={884} />
            <div>
              <h1>Single central record</h1>
              <p>{club.name}{setting ? ` · ${setting}` : ''}</p>
            </div>
            <dl>
              <div><dt>Prepared for</dt><dd>{purpose ? scrPurposeLabels[purpose] : ''}</dd></div>
              <div><dt>Produced</dt><dd>{formatDateTime(new Date().toISOString())}</dd></div>
              <div><dt>By</dt><dd>{email}</dd></div>
              <div><dt>Staff</dt><dd>{rows.length} · {startReady} with ID, right to work and DBS verified</dd></div>
            </dl>
          </header>

          <div className="table-scroll">
            <table className="scr-table">
              <thead>
                <tr>
                  <th>Name{personal ? ', date of birth, address' : ''}, role and start date</th>
                  {(rows[0]?.checks ?? []).map((c) => <th key={c.key}>{c.full}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ r, checks }) => (
                  <tr key={r.person_id}>
                    <td className="scr-person">
                      <strong>{r.last_name}, {r.first_name}</strong>
                      {personal && <span>Born {r.date_of_birth ? shortDate(r.date_of_birth) : 'not recorded'}</span>}
                      {personal && <span>{r.home_address ?? 'Address not recorded'}</span>}
                      <span>{[r.job_title ?? (r.work_area ? workAreaLabels[r.work_area] : null), r.setting].filter(Boolean).join(' · ')}</span>
                      <span>Started {r.start_date ? shortDate(r.start_date) : 'not recorded'}</span>
                    </td>
                    {checks.map((c) => (
                      <td key={c.key} className={`scr-check is-${c.status}`}>
                        <b>{mark(c)}</b>
                        {c.date && <span className="scr-date">{shortDate(c.date)}</span>}
                        {c.detail && <span>{c.detail}</span>}
                        {c.by && <small>by {who(c.by)}</small>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="scr-doc-foot">
            <p>
              <b>Key:</b> ✓ check completed (date it was completed or the certificate seen) · N/A not required for the role ·
              ✗ needs action · … not yet done. “By” shows who verified the check.
            </p>
            <p>
              This record shows the safer recruitment and vetting checks Onside Coaching has completed for each current member of
              staff, following Keeping Children Safe in Education (Part 3) and the EYFS statutory framework. Supporting evidence is
              held securely and can be seen on request.
            </p>
            <div className="scr-sign">
              <span>Checked by (name and role)</span>
              <span>Signature</span>
              <span>Date</span>
            </div>
          </footer>
        </article>
      )}
    </HubShell>
  );
}
