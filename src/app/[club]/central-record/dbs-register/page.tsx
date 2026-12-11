import { FileCheck2, ShieldCheck } from 'lucide-react';
import { BackLink, Field, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { HubShell } from '@/components/hub-shell';
import { PrintButton } from '@/components/print-button';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDateTime } from '@/lib/labels';
import type { CentralRecordRow } from '@/lib/types';

export const metadata = { title: 'DBS staff register' };

const COMPANY = {
  legal: 'Onside Coaching (Childcare & PE) Ltd',
  address: 'Woodcote House, The Warwickshire Golf Club, Leek Wootton, Warwickshire CV35 7QT',
  web: 'onsidecoaching.co.uk',
};

/** A DBS certificate is renewed every three years under the club's package; flag it from six months before. */
const RENEW_YEARS = 3;
/** "Renewal due" shows (on screen only) from six months before. */

const ukDate = (d: string) =>
  new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/London' })
    .format(new Date(`${d}T12:00:00Z`));
const plusYears = (d: string, years: number) => {
  const date = new Date(`${d}T12:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString().slice(0, 10);
};
/** September to August, e.g. 2026/27. */
const academicYear = (today: string) => {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const start = m >= 9 ? y : y - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
};

/**
 * The DBS staff register for schools: everyone active whose DBS is verified on the hub, with the
 * certificate number, level and issue date. It is built live from the checks each time, so it is
 * always current. For a school, only staff at their setting are listed. Producing it is logged.
 */
export default async function DbsRegisterPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);
  const setting = (param(query.setting) ?? '').slice(0, 120).trim();
  const produce = param(query.go) === '1';

  const { data } = await supabase.from('central_record')
    .select('person_id, first_name, last_name, setting, dbs_status, dbs_checked_on, dbs_certificate, barred_list_status')
    .eq('org_id', club.id).eq('status', 'active').order('last_name').order('first_name');
  const everyone = (data ?? []) as Pick<CentralRecordRow,
    'person_id' | 'first_name' | 'last_name' | 'setting' | 'dbs_status' | 'dbs_checked_on' | 'dbs_certificate' | 'barred_list_status'>[];
  const settings = [...new Set(everyone.map((r) => r.setting).filter((v): v is string => Boolean(v)))].sort();
  const inScope = everyone.filter((r) => !setting || r.setting === setting);
  // On the register: DBS verified with a certificate number and issue date.
  const listed = inScope.filter((r) => r.dbs_status === 'verified' && r.dbs_certificate && r.dbs_checked_on);
  const missing = inScope.filter((r) => !listed.includes(r));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());

  let logged = true;
  if (produce) {
    const { error } = await supabase.rpc('log_central_record_export', {
      p_org: club.id, p_purpose: setting ? 'school' : 'internal', p_setting: setting || null, p_format: 'dbs_register', p_count: listed.length,
    });
    logged = !error;
  }
  const sixMonths = (() => { const d = new Date(`${today}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 6); return d.toISOString().slice(0, 10); })();

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="central-record">
      <div className="no-print">
        <BackLink href={`/${club.slug}/central-record`}>Central record</BackLink>
        <PageHeading eyebrow="Compliance" title="DBS staff register"
          description="Built live from the hub: everyone active with a verified DBS. Print it or save it as a PDF for a school." />
        <Panel title="Who is it for?" description="For a school, choose their setting so they only see the staff who work with them. Each copy is logged.">
          <form className="form panel-body" method="get">
            <input type="hidden" name="go" value="1" />
            <div className="form-row">
              <Field label="Staff">
                <select name="setting" defaultValue={setting}>
                  <option value="">Everyone ({everyone.length} active)</option>
                  {settings.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
            </div>
            <div className="button-row">
              <button className="button accent" type="submit"><FileCheck2 size={16} aria-hidden="true" /> Show the register</button>
              {produce && logged && <PrintButton label="Print or save as PDF" />}
            </div>
            {!logged && <p className="small muted">This copy couldn’t be logged. Please try again before sharing it.</p>}
          </form>
          {produce && missing.length > 0 && (
            <div className="panel-body dbs-missing">
              <p><strong>{missing.length} active {missing.length === 1 ? 'person isn’t' : 'people aren’t'} on this register</strong> because their DBS isn’t
                verified with a number and issue date on the hub:</p>
              <p className="small">{missing.map((m) => `${m.first_name} ${m.last_name}`).join(', ')}</p>
            </div>
          )}
        </Panel>
      </div>

      {produce && logged && (
        <article className="dbs-doc">
          <header className="dbs-doc-head">
            <div>
              <h1>DBS Staff Register</h1>
              <p className="dbs-co">{COMPANY.legal}</p>
              <p>{COMPANY.address}</p>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/onside-coaching.png" alt="Onside Coaching" width={2048} height={884} />
          </header>
          <dl className="dbs-strip">
            <div><dt>Academic year</dt><dd>{academicYear(today)}</dd></div>
            <div><dt>Staff</dt><dd>{setting || 'All settings'}</dd></div>
            <div><dt>On this register</dt><dd>{listed.length}</dd></div>
            <div><dt>Correct at</dt><dd>{formatDateTime(new Date().toISOString())}</dd></div>
          </dl>
          <p className="dbs-live"><ShieldCheck size={13} aria-hidden="true" /> Live from the Onside Hub: produced from each person’s verified DBS record at the time shown. Confidential, for safeguarding and compliance use only.</p>

          <table className="dbs-table">
            <thead>
              <tr>
                <th>First name</th><th>Surname</th><th>DBS certificate number</th><th>DBS level</th><th>Certificate issue date</th>
              </tr>
            </thead>
            <tbody>
              {listed.map((r) => (
                <tr key={r.person_id}>
                  <td>{r.first_name}</td>
                  <td>{r.last_name}</td>
                  <td className="dbs-num">{r.dbs_certificate}</td>
                  <td>{r.barred_list_status === 'verified' ? 'Enhanced with Children’s Barred List' : 'Enhanced'}</td>
                  <td className="dbs-date">
                    {ukDate(r.dbs_checked_on!)}
                    {plusYears(r.dbs_checked_on!, RENEW_YEARS) <= sixMonths && <small className="no-print"> renewal due</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <section className="dbs-info">
            <h2>Important information for schools</h2>
            <p>
              This register should be read alongside {COMPANY.legal}’s current Letter of Assurance and insurance documentation.
              Onside confirms that the individuals listed have completed the appropriate safer-recruitment checks for their roles,
              including an Enhanced DBS certificate with children’s barred-list information. Staff are not expected to carry or
              routinely present their physical DBS certificate.
            </p>
          </section>
          <footer className="dbs-foot">{COMPANY.legal} | {COMPANY.web}</footer>
        </article>
      )}
    </HubShell>
  );
}
