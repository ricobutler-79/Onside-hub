import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { detectMimeType } from '@/lib/files';

/** The photo on a person's Onside ID, for the club's own team. Row level security decides who can read it. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ club: string; personId: string }> }) {
  const { club: slug, personId } = await params;
  const { supabase, club } = await requireMember(slug, ADMIN_ROLES);

  const { data } = await supabase.from('people').select('photo_path').eq('org_id', club.id).eq('id', personId).maybeSingle();
  const path = (data as { photo_path: string | null } | null)?.photo_path;
  if (!path) return new NextResponse('Not found', { status: 404 });

  const { data: file } = await supabase.storage.from('staff-photos').download(path);
  if (!file) return new NextResponse('Not found', { status: 404 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectMimeType(bytes);
  const type = detected === 'image/jpeg' || detected === 'image/png' ? detected : null;
  if (!type) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store' } });
}
