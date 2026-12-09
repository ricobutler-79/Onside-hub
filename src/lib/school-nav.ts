// What a school contact can move between: every published statement and, when Onside shares
// drafts for review, the unpublished months too. Oldest first, so the strip reads like a calendar.
import type { createClient } from '@/lib/supabase/server';

export type SchoolNavItem = { key: string; month: string; site: string; href: string; draft: boolean };

export async function loadSchoolNav(supabase: Awaited<ReturnType<typeof createClient>>): Promise<SchoolNavItem[]> {
  const [{ data: published }, { data: drafts }] = await Promise.all([
    supabase.from('profit_statements').select('id, month, snapshot->>site').is('superseded_at', null).order('month').limit(48),
    supabase.rpc('school_review_months'),
  ]);
  const items: SchoolNavItem[] = [
    ...((published ?? []) as { id: string; month: string; site: string }[])
      .map((s) => ({ key: s.id, month: s.month, site: s.site, href: `/apply/statements/${s.id}`, draft: false })),
    ...((drafts ?? []) as { month_id: string; month: string; site: string }[])
      .map((d) => ({ key: d.month_id, month: d.month, site: d.site, href: `/apply/statements/draft/${d.month_id}`, draft: true })),
  ];
  return items.sort((a, b) => a.site.localeCompare(b.site) || a.month.localeCompare(b.month));
}

/**
 * The same strip for finance's "View as the school": this site's published statements and the
 * unpublished months the school would be shown, with the hub's own addresses.
 */
export async function loadHubSchoolNav(
  supabase: Awaited<ReturnType<typeof createClient>>, clubId: string, siteId: string, base: string,
): Promise<SchoolNavItem[]> {
  const [{ data: published }, { data: ahead }] = await Promise.all([
    supabase.from('profit_statements').select('id, month, snapshot->>site')
      .eq('org_id', clubId).eq('site_id', siteId).is('superseded_at', null).is('withdrawn_at', null).order('month').limit(48),
    supabase.rpc('profit_share_report_preview', { p_site: siteId }),
  ]);
  const items: SchoolNavItem[] = [
    ...((published ?? []) as { id: string; month: string; site: string }[])
      .map((s) => ({ key: s.id, month: s.month, site: s.site, href: `${base}/statements/${s.id}`, draft: false })),
    ...((ahead ?? []) as { month: string; site: string; is_preview: boolean }[]).filter((r) => r.is_preview)
      .map((r) => ({ key: `draft:${r.month.slice(0, 7)}`, month: r.month, site: r.site, href: `${base}/${siteId}/school-view/${r.month.slice(0, 7)}`, draft: true })),
  ];
  return items.sort((a, b) => a.month.localeCompare(b.month));
}
