import Link from 'next/link';
import { LinkPending } from '@/components/link-pending';
import { HubShell } from '@/components/hub-shell';
import { Flash, PageHeading, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatRange } from '@/lib/labels';
import type { DateRange, LeaveBalance, LeaveRequest, LeaveYear, Person } from '@/lib/types';
import { AllowancesTab } from './allowances-tab';
import { RequestsTab } from './requests-tab';
import { SettingsTab } from './settings-tab';

export const metadata = { title: 'Annual leave' };

const TABS = [
  { key: 'requests', label: 'Requests' },
  { key: 'allowances', label: 'Staff allowances' },
  { key: 'settings', label: 'Leave year settings' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export default async function LeavePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const { data: yearRows } = await supabase
    .from('leave_years')
    .select('id, starts_on, ends_on, full_time_days, full_time_week')
    .eq('org_id', club.id)
    .order('starts_on', { ascending: false });
  const years = (yearRows ?? []) as LeaveYear[];
  const today = new Date().toISOString().slice(0, 10);
  const year =
    years.find((y) => y.id === param(query.year)) ??
    years.find((y) => y.starts_on <= today && y.ends_on >= today) ??
    years[0];
  const requested = param(query.tab) as Tab | undefined;
  const tab: Tab = !year ? 'settings' : TABS.some((t) => t.key === requested) ? requested! : 'requests';

  // Everything below is for the chosen leave year.
  const [balancesResult, requestsResult, peopleResult, closuresResult, schoolResult, bankResult] = year
    ? await Promise.all([
        supabase.from('leave_balances').select('*').eq('leave_year_id', year.id),
        supabase.from('leave_requests').select('*').eq('org_id', club.id)
          .gte('ends_on', year.starts_on).lte('starts_on', year.ends_on).order('starts_on'),
        supabase.from('people').select('id, first_name, last_name, status').eq('org_id', club.id)
          .neq('status', 'left').order('last_name'),
        supabase.from('leave_closures').select('*').eq('leave_year_id', year.id).order('starts_on'),
        supabase.from('school_holidays').select('*').eq('leave_year_id', year.id).order('starts_on'),
        supabase.from('bank_holidays').select('day, label').eq('org_id', club.id)
          .gte('day', year.starts_on).lte('day', year.ends_on).order('day'),
      ])
    : [];

  const people = (peopleResult?.data ?? []) as Pick<Person, 'id' | 'first_name' | 'last_name' | 'status'>[];
  const names = new Map(people.map((p) => [p.id, `${p.first_name} ${p.last_name}`]));
  const yearQuery = year ? `&year=${year.id}` : '';

  // Headline numbers for the tiles.
  const allRequests = (requestsResult?.data ?? []) as LeaveRequest[];
  const allBalances = (balancesResult?.data ?? []) as LeaveBalance[];
  const inThirtyDays = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const approved = allRequests.filter((r) => r.status === 'approved');
  const toDecide = allRequests.filter((r) => r.status === 'pending' || (r.status === 'approved' && r.cancel_requested)).length;
  const offToday = new Set(approved.filter((r) => r.starts_on <= today && r.ends_on >= today).map((r) => r.person_id)).size;
  const offSoon = new Set(approved.filter((r) => r.starts_on > today && r.starts_on <= inThirtyDays).map((r) => r.person_id)).size;
  const withAllowance = new Set(allBalances.map((b) => b.person_id));
  const noAllowance = people.filter((p) => p.status === 'active' && !withAllowance.has(p.id)).length;

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="leave" root>
      <PageHeading
        eyebrow="Your team"
        title="Annual leave"
        description={year ? `Leave year ${formatRange(year.starts_on, year.ends_on)}` : 'Set up your first leave year to get started.'}
      >
        {years.length > 1 && (
          <form method="get" className="button-row">
            <input type="hidden" name="tab" value={tab} />
            <label className="visually-hidden" htmlFor="year">Leave year</label>
            <select id="year" name="year" defaultValue={year?.id}>
              {years.map((y) => <option key={y.id} value={y.id}>{formatRange(y.starts_on, y.ends_on)}</option>)}
            </select>
            <button className="button secondary small" type="submit">Show</button>
          </form>
        )}
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {year && (
        <>
          <div className="summary-tiles four">
            <Link className={`summary-tile ${toDecide > 0 ? 'is-bad' : 'is-good'}`} href={`?tab=requests${yearQuery}`}>
              <span>To decide</span>
              <strong>{toDecide}</strong>
            </Link>
            <div className="summary-tile is-ready">
              <span>Off today</span>
              <strong>{offToday}</strong>
            </div>
            <div className="summary-tile">
              <span>Off in the next 30 days</span>
              <strong>{offSoon}</strong>
            </div>
            <Link className={`summary-tile ${noAllowance > 0 ? 'is-warn' : 'is-good'}`} href={`?tab=allowances${yearQuery}`}>
              <span>Staff without an allowance</span>
              <strong>{noAllowance}</strong>
            </Link>
          </div>
          <nav className="tabs" aria-label="Leave sections">
            {TABS.map((t) => (
              <Link key={t.key} className="tab" href={`?tab=${t.key}${yearQuery}`} aria-current={t.key === tab ? 'page' : undefined}><LinkPending />
                {t.label}
                {t.key === 'requests' && toDecide > 0 && <span className="tab-count is-alert">{toDecide}</span>}
              </Link>
            ))}
          </nav>
        </>
      )}

      {tab === 'requests' && year && (
        <RequestsTab
          clubSlug={club.slug}
          year={year}
          names={names}
          requests={(requestsResult?.data ?? []) as LeaveRequest[]}
          balances={(balancesResult?.data ?? []) as LeaveBalance[]}
          today={today}
        />
      )}
      {tab === 'allowances' && year && (
        <AllowancesTab
          clubSlug={club.slug}
          year={year}
          names={names}
          people={people}
          balances={(balancesResult?.data ?? []) as LeaveBalance[]}
        />
      )}
      {tab === 'settings' && (
        <SettingsTab
          clubSlug={club.slug}
          year={year}
          closures={(closuresResult?.data ?? []) as DateRange[]}
          schoolHolidays={(schoolResult?.data ?? []) as DateRange[]}
          bankHolidays={(bankResult?.data ?? []) as { day: string; label: string }[]}
        />
      )}
    </HubShell>
  );
}
