import Link from 'next/link';
import { LinkPending } from '@/components/link-pending';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HubShell } from '@/components/hub-shell';
import { SchoolContacts } from '@/components/school-contacts';
import { Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { requireFinance } from '@/lib/auth';
import { formatMonth, formatPounds } from '@/lib/labels';
import { MONTH, formatBps, lastMonth, moveMonth, statusPill } from '@/lib/profit-share';
import type { ProfitMonthTotals, SchoolContact, Site } from '@/lib/types';
import { addContact, openMonth, removeContact, sendContactLink } from './actions';

export const metadata = { title: 'Profit share' };

export default async function ProfitSharePage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireFinance(slug);
  const requested = param(query.month);
  const month = requested && MONTH.test(requested) ? requested : lastMonth();

  const [sitesResult, agreementsResult, monthsResult, contactsResult] = await Promise.all([
    supabase.from('sites').select('id, name, kind, is_active').eq('org_id', club.id).order('name'),
    supabase.from('profit_agreements').select('site_id'),
    supabase.from('profit_month_totals').select('*').eq('org_id', club.id).eq('month', `${month}-01`),
    supabase.from('school_contacts').select('id, site_id, name, email').eq('org_id', club.id).order('name'),
  ]);
  const contacts = (contactsResult.data ?? []) as Pick<SchoolContact, 'id' | 'site_id' | 'name' | 'email'>[];
  const contactsFor = (siteId: string) => contacts.filter((c) => c.site_id === siteId);
  const sites = (sitesResult.data ?? []) as Pick<Site, 'id' | 'name' | 'kind' | 'is_active'>[];
  const withAgreement = new Set((agreementsResult.data ?? []).map((a: { site_id: string }) => a.site_id));
  const months = new Map(((monthsResult.data ?? []) as ProfitMonthTotals[]).map((m) => [m.site_id, m]));
  const partners = sites.filter((s) => withAgreement.has(s.id));
  const others = sites.filter((s) => !withAgreement.has(s.id) && s.is_active);
  const base = `/${club.slug}/profit-share`;
  const started = partners.map((site) => months.get(site.id)).filter((m): m is ProfitMonthTotals => Boolean(m));
  const published = started.filter((m) => m.status === 'published').length;
  const notStarted = partners.length - started.length;
  const requestedTab = param(query.tab);
  const tab = requestedTab === 'others' && others.length > 0 ? 'others' : requestedTab === 'contacts' ? 'contacts' : 'partners';
  // Sites to list on the contacts tab: partner schools, plus any other site that already has a contact.
  const contactSites = sites.filter((s) => withAgreement.has(s.id) || contactsFor(s.id).length > 0);

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="profit-share" root>
      <PageHeading eyebrow="Finance" title={`Profit share · ${formatMonth(month)}`}
        description="Each partner school’s share of the month’s profit, worked out from the income and costs you enter.">
        <Link className="button secondary" href={`?month=${moveMonth(month, -1)}`} aria-label="Previous month"><ChevronLeft size={16} aria-hidden="true" /></Link>
        <Link className="button secondary" href={`?month=${moveMonth(month, 1)}`} aria-label="Next month"><ChevronRight size={16} aria-hidden="true" /></Link>
      </PageHeading>
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {sites.length > 0 && (
        <>
          <div className="summary-tiles four">
            <div className="summary-tile is-ready">
              <span>Partner schools</span>
              <strong>{partners.length}</strong>
            </div>
            <div className={`summary-tile${partners.length > 0 && published === partners.length ? ' is-good' : ''}`}>
              <span>Published</span>
              <strong>{published}</strong>
            </div>
            <div className={`summary-tile${started.length - published > 0 ? ' is-warn' : ''}`}>
              <span>In progress</span>
              <strong>{started.length - published}</strong>
            </div>
            <div className={`summary-tile${notStarted > 0 ? ' is-bad' : ' is-good'}`}>
              <span>Not started</span>
              <strong>{notStarted}</strong>
            </div>
          </div>
          <nav className="tabs" aria-label="Profit share sections">
            <Link className="tab" href={`?month=${month}`} aria-current={tab === 'partners' ? 'page' : undefined}><LinkPending />
              Partner schools <span className="tab-count">{partners.length}</span>
            </Link>
            <Link className="tab" href={`?month=${month}&tab=contacts`} aria-current={tab === 'contacts' ? 'page' : undefined}><LinkPending />
              School contacts <span className="tab-count">{contacts.length}</span>
            </Link>
            {others.length > 0 && (
              <Link className="tab" href={`?month=${month}&tab=others`} aria-current={tab === 'others' ? 'page' : undefined}><LinkPending />
                Sites without an agreement <span className="tab-count">{others.length}</span>
              </Link>
            )}
          </nav>
        </>
      )}

      {tab === 'partners' && sites.length > 0 && (
      <Panel title="Partner schools" description="Sites with a profit share agreement.">
        {partners.length === 0 ? (
          <p className="empty">No agreements yet. <Link href={`?month=${month}&tab=others`}>Choose a site</Link> to set one up.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Site</th><th>Status</th><th>Income</th><th>Costs</th><th>Rate</th><th>School share</th><th /></tr></thead>
              <tbody>
                {partners.map((site) => {
                  const m = months.get(site.id);
                  return (
                    <tr key={site.id}>
                      <td>
                        <Link href={`${base}/${site.id}`}>{site.name}</Link>
                        <small>
                          <Link href={`?month=${month}&tab=contacts#site-${site.id}`}>
                            {contactsFor(site.id).length === 0 ? 'No school contacts yet' : contactsFor(site.id).map((c) => c.name).join(', ')}
                          </Link>
                          {' · '}<Link href={`${base}/${site.id}/school-view`}>View as the school</Link>
                        </small>
                      </td>
                      <td>{m ? <Pill tone={statusPill[m.status].tone}>{statusPill[m.status].label}</Pill> : <span className="muted">Not started</span>}</td>
                      <td>{m ? formatPounds(m.income_pence) : '—'}</td>
                      <td>{m ? formatPounds(m.cost_pence) : '—'}</td>
                      <td>{m ? formatBps(m.school_share_bps) : '—'}</td>
                      <td>{m ? <strong>{formatPounds(m.school_share_pence)}</strong> : '—'}</td>
                      <td>
                        <form action={openMonth}>
                          <input type="hidden" name="club" value={club.slug} />
                          <input type="hidden" name="site_id" value={site.id} />
                          <input type="hidden" name="month" value={month} />
                          <button className="button secondary small" type="submit">{m ? 'Open' : 'Start month'}</button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      )}

      {tab === 'contacts' && sites.length > 0 && (
        <SchoolContacts
          clubSlug={club.slug}
          base={base}
          sites={contactSites}
          partners={partners}
          contacts={contacts}
          actions={{ add: addContact, remove: removeContact, send: sendContactLink }}
        />
      )}

      {tab === 'others' && (
        <Panel title="Other sites" description="Set up an agreement to start sharing profit with the school.">
          <table className="table">
            <tbody>
              {others.map((site) => (
                <tr key={site.id}>
                  <td>{site.name}</td>
                  <td><Link className="button secondary small" href={`${base}/${site.id}`}>Set up agreement</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {sites.length === 0 && (
        <Panel title="No sites yet">
          <p className="empty">Add your sites first, under <Link href={`/${club.slug}/sites`}>Sites</Link>.</p>
        </Panel>
      )}
    </HubShell>
  );
}
