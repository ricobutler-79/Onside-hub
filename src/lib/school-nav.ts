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
