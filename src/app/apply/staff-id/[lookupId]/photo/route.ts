import { NextResponse, type NextRequest } from 'next/server';
import { requireApplicant } from '@/lib/auth';
import { detectMimeType } from '@/lib/files';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The photo for an Onside ID a school contact looked up in the last 15 minutes. The database decides. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ lookupId: string }> }) {
  const { lookupId } = await params;
  if (!UUID.test(lookupId)) return new NextResponse('Not found', { status: 404 });
  const { supabase } = await requireApplicant();

  const { data: path } = await supabase.rpc('school_staff_photo', { p_lookup: lookupId });
  if (!path) return new NextResponse('Not found', { status: 404 });

  const { data: file } = await supabase.storage.from('staff-photos').download(path as string);
  if (!file) return new NextResponse('Not found', { status: 404 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectMimeType(bytes);
  const type = detected === 'image/jpeg' || detected === 'image/png' ? detected : null;
  if (!type) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store' } });
}
