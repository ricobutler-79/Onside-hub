import { NextResponse, type NextRequest } from 'next/server';
import { requireApplicant } from '@/lib/auth';
import { PHOTO_BUCKET, photoResponse } from '@/lib/photos';

type Params = { personId: string };

/** The signed-in member of staff's own ID photo. my_onside_id() only returns their own records. */
export async function GET(_request: NextRequest, { params }: { params: Promise<Params> }) {
  const { personId } = await params;
  const { supabase } = await requireApplicant();

  const { data } = await supabase.rpc('my_onside_id');
  const card = ((data ?? []) as { person_id: string; photo_path: string | null }[]).find((c) => c.person_id === personId);
  if (!card?.photo_path) return new NextResponse('Not found', { status: 404 });

  const { data: blob } = await supabase.storage.from(PHOTO_BUCKET).download(card.photo_path);
  return photoResponse(blob);
}
