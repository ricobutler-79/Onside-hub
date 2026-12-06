import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { PHOTO_BUCKET, photoResponse } from '@/lib/photos';

type Params = { club: string; personId: string };

/** The person's OnsideID photo. Row level security and the storage policy both decide. */
export async function GET(_request: NextRequest, { params }: { params: Promise<Params> }) {
  const { club: slug, personId } = await params;
  const { supabase, club } = await requireMember(slug, ADMIN_ROLES);

  const { data } = await supabase
    .from('people').select('photo_path').eq('org_id', club.id).eq('id', personId).maybeSingle();
  const path = (data as { photo_path: string | null } | null)?.photo_path;
  if (!path) return new NextResponse('Not found', { status: 404 });

  const { data: blob } = await supabase.storage.from(PHOTO_BUCKET).download(path);
  return photoResponse(blob);
}
