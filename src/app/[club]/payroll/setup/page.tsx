import Link from 'next/link';
import { Search } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { BackLink, Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatDate, formatDateTime, formatPounds, holidayPayMethodLabels } from '@/lib/labels';
import type { HolidayPayMethod, PayRate } from '@/lib/types';
import { addPayRate, saveHolidayMethod, saveHolidayMethodForAll, savePayrollEmail, sendPayrollRequest } from '../actions';

export const metadata = { title: 'Pay rates and new starters' };

type Person = { id: string; first_name: string; last_name: string; email: string | null; start_date: string | null; setting: string | null };
type Request = { person_id: string; sent_to: string; sent_at: string };

export default async function PayrollSetupPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const today = new Date().toISOString().slice(0, 10);

  const [peopleResult, ratesResult, settingsResult, requestsResult, holidayResult] = await Promise.all([
    supabase.from('people').select('id, first_name, last_name, email, start_date, setting').eq('org_id', club.id).eq('status', 'active')
      .order('first_name').order('last_name'),
    supabase.from('pay_rates').select('id, person_id, from_date, basis, hourly_pence, reason').eq('org_id', club.id)
      .order('from_date', { ascending: false }),
    supabase.from('payroll_settings').select('payroll_email').eq('org_id', club.id).maybeSingle(),
    supabase.from('payroll_requests').select('person_id, sent_to, sent_at').eq('org_id', club.id).order('sent_at', { ascending: false }),
    supabase.from('holiday_pay_settings').select('person_id, method').eq('org_id', club.id),
  ]);
  const holidayMethod = new Map(((holidayResult.data ?? []) as { person_id: string; method: HolidayPayMethod }[])
    .map((h) => [h.person_id, h.method]));
  const people = (peopleResult.data ?? []) as Person[];
  const rates = (ratesResult.data ?? []) as PayRate[];
  const payrollEmail = (settingsResult.data as { payroll_email: string | null } | null)?.payroll_email ?? '';
  const requests = (requestsResult.data ?? []) as Request[];
  const currentRate = (personId: string) => rates.find((r) => r.person_id === personId && r.from_date <= today)
    ?? rates.filter((r) => r.person_id === personId).at(-1);
  const lastRequest = (personId: string) => requests.find((r) => r.person_id === personId);

  // Filters: name search and setting (where they work). Both stay in the address so saving keeps them.
  const rawSearch = (param(query.q) ?? '').slice(0, 80).trim();
  const search = rawSearch.toLowerCase();
  const settings = [...new Set(people.map((p) => p.setting?.trim()).filter((v): v is string => !!v))]
    .sort((a, b) => a.localeCompare(b));
  const wantedSetting = (param(query.setting) ?? '').trim();
  const setting = settings.find((v) => v.toLowerCase() === wantedSetting.toLowerCase()) ?? '';
  const shown = people.filter((p) =>
    (!setting || p.setting?.trim() === setting)
    && (!search || `${p.first_name} ${p.last_name}`.toLowerCase().includes(search)));
  const shownHourly = shown.filter((p) => currentRate(p.id)?.basis !== 'salary');
  const filterHref = (value: string) => {
    const parts = [rawSearch && `q=${encodeURIComponent(rawSearch)}`, value && `setting=${encodeURIComponent(value)}`].filter(Boolean);
    return parts.length ? `?${parts.join('&')}` : '?';
  };
  const hidden = (
    <>
      <input type="hidden" name="club" value={club.slug} />
      {rawSearch && <input type="hidden" name="q" value={rawSearch} />}
      {setting && <input type="hidden" name="setting" value={setting} />}
    </>
  );

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="payroll">
      <BackLink href={`/${club.slug}/payroll`}>Payroll</BackLink>
      <PageHeading eyebrow="Payroll" title="Pay rates and new starters" />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="grid-sidebar">
        <div>
          <Panel title="Staff" description="The rate in force on the day of a shift is used. Hourly staff get 12.07% holiday pay on top, rolled up each month or built up and paid in December, April and August.">
            {people.length > 0 && (
              <div className="filter-bar">
                <form className="search-box" role="search">
                  <Search size={16} aria-hidden="true" />
                  <label className="visually-hidden" htmlFor="q">Search by name</label>
                  <input id="q" name="q" type="search" defaultValue={rawSearch} placeholder="Search by name" maxLength={80} />
                  {setting && <input type="hidden" name="setting" value={setting} />}
                </form>
                {settings.length > 0 && (
                  <div className="chips scroll" role="group" aria-label="Filter by setting">
                    <Link className="chip" href={filterHref('')} aria-current={!setting ? 'true' : undefined}>All · {people.length}</Link>
                    {settings.map((v) => (
                      <Link key={v} className="chip" href={filterHref(v)} aria-current={setting === v ? 'true' : undefined}>
                        {v} · {people.filter((p) => p.setting?.trim() === v).length}
                      </Link>
                    ))}
                  </div>
                )}
                {shownHourly.length > 1 && (
                  <form className="button-row" action={saveHolidayMethodForAll}>
                    {hidden}
                    {shownHourly.map((p) => <input key={p.id} type="hidden" name="person_ids" value={p.id} />)}
                    <label className="small" htmlFor="method-all">Holiday pay for the {shownHourly.length} hourly staff shown</label>
                    <select id="method-all" name="method" defaultValue="termly">
                      {(Object.keys(holidayPayMethodLabels) as HolidayPayMethod[]).map((m) => (
                        <option key={m} value={m}>{holidayPayMethodLabels[m]}</option>
                      ))}
                    </select>
                    <button className="button secondary small" type="submit">Set for all {shownHourly.length}</button>
                  </form>
                )}
              </div>
            )}
            {people.length === 0 ? (
              <p className="empty">No active staff yet.</p>
            ) : shown.length === 0 ? (
              <p className="empty">Nobody matches. <Link href="?">Clear the filter</Link></p>
            ) : (
              <div className="table-scroll">
                <table className="table">
                  <thead><tr><th>Name</th><th>Pay</th><th>Holiday pay</th><th>Payroll set-up</th></tr></thead>
                  <tbody>
                    {shown.map((p) => {
                      const rate = currentRate(p.id);
                      const request = lastRequest(p.id);
                      return (
                        <tr key={p.id}>
                          <td>{p.first_name} {p.last_name}{(p.setting || p.start_date) && <small>{[p.setting, p.start_date && `Started ${formatDate(p.start_date)}`].filter(Boolean).join(' · ')}</small>}</td>
                          <td>
                            {!rate ? <Pill tone="warn">No rate</Pill>
                              : rate.basis === 'salary' ? 'Salaried'
                              : `${formatPounds(rate.hourly_pence)} an hour`}
                            {rate && <small>from {formatDate(rate.from_date)}</small>}
                          </td>
                          <td>
                            {rate?.basis === 'salary' ? (
                              <small>Books leave, paid as usual</small>
                            ) : (
                              <form className="button-row" action={saveHolidayMethod}>
                                {hidden}
                                <input type="hidden" name="person_id" value={p.id} />
                                <select name="method" aria-label={`Holiday pay for ${p.first_name} ${p.last_name}`}
                                  defaultValue={holidayMethod.get(p.id) ?? 'rolled_up'}>
                                  {(Object.keys(holidayPayMethodLabels) as HolidayPayMethod[]).map((m) => (
                                    <option key={m} value={m}>{holidayPayMethodLabels[m]}</option>
                                  ))}
                                </select>
                                <button className="button secondary small" type="submit">Save</button>
                              </form>
                            )}
                          </td>
                          <td>
                            {request ? (
                              <small>Requested {formatDateTime(request.sent_at)}</small>
                            ) : (
                              <form className="button-row" action={sendPayrollRequest}>
                                {hidden}
                                <input type="hidden" name="person_id" value={p.id} />
                                <button className="button secondary small" type="submit" disabled={!payrollEmail || !p.email}>
                                  Ask payroll to invite
                                </button>
                                {!p.email && <small>No email on file</small>}
                              </form>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div>
          <Panel title="Set a pay rate">
            <form className="form panel-body" action={addPayRate}>
              {hidden}
              <Field label="Who">
                <select name="person_id" required>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.first_name} {p.last_name}</option>)}
                </select>
              </Field>
              <div className="form-row">
                <Field label="From"><input name="from_date" type="date" defaultValue={today} required /></Field>
                <Field label="Basis">
                  <select name="basis" defaultValue="hourly">
                    <option value="hourly">Hourly</option>
                    <option value="salary">Salaried</option>
                  </select>
                </Field>
              </div>
              <Field label="Hourly rate (£)" hint="Leave blank for salaried staff"><input name="hourly" inputMode="decimal" placeholder="12.60" maxLength={12} /></Field>
              <Field label="Reason (optional)"><input name="reason" maxLength={300} placeholder="April pay rise" /></Field>
              <button className="button primary" type="submit" disabled={people.length === 0}>Save rate</button>
            </form>
          </Panel>

          <Panel title="Payroll provider" description="New-starter requests are emailed here.">
            <form className="form panel-body" action={savePayrollEmail}>
              {hidden}
              <Field label="Email"><input name="payroll_email" type="email" maxLength={254} defaultValue={payrollEmail} /></Field>
              <button className="button secondary small" type="submit">Save</button>
            </form>
          </Panel>
        </div>
      </div>
    </HubShell>
  );
}
