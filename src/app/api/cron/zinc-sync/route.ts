import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { syncScreening } from '@/lib/zinc';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Keeps Zinc checks up to date without anyone pressing Refresh. Vercel's scheduler calls this each
 * weekday morning (vercel.json) with the CRON_SECRET; anyone else gets a 404. For every Zinc check
 * that hasn't finished it asks Zinc for the latest and records it through the same function as the
 * Refresh button (syncScreening, which re-fetches from Zinc and writes via apply_zinc_update).
 * It only updates what Zinc says. It never marks a check as verified: HR still reviews the report
 * and records the DBS themselves. Only counts are returned; nothing personal is logged.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret ?? ''}`;
  if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new NextResponse(null, { status: 404 });
  }

  const { data, error } = await createAdminClient()
    .from('screening_requests')
    .select('id, org_id, provider_request_id, status')
    .not('provider_request_id', 'is', null)
    .order('requested_at', { ascending: false })
    .limit(200);
  if (error) return NextResponse.json({ ok: false }, { status: 500 });

  const open = ((data ?? []) as { id: string; org_id: string; provider_request_id: string; status: string | null }[])
    .filter((r) => !['completed', 'reviewed', 'cancelled'].includes(r.status ?? 'pending'));

  let updated = 0;
  let failed = 0;
  for (const row of open) {
    try {
      await syncScreening(row.id, row.org_id, row.provider_request_id);
      updated += 1;
    } catch {
      // One club's Zinc being unreachable shouldn't stop the others.
      failed += 1;
    }
  }
  return NextResponse.json({ ok: true, open: open.length, updated, failed });
}
