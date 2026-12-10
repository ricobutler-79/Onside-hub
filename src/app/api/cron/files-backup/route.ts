import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { backUpFiles } from '@/lib/file-backup';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Weekly second copy of uploaded files (vercel.json), with the CRON_SECRET; anyone else gets a 404.
 * Copies new files into the private files-backup bucket. Returns counts only; nothing personal is logged.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret ?? ''}`;
  if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new NextResponse(null, { status: 404 });
  }
  try {
    const result = await backUpFiles(createAdminClient());
    return NextResponse.json({ ok: result.failed === 0, ...result });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
