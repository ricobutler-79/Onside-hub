import { NextResponse, type NextRequest } from 'next/server';
import { HR_ROLES, requireMember } from '@/lib/auth';

type Params = { club: string; personId: string; requestId: string };

/** Opens the PDF that was sent for signature (HR). The link expires after 60 seconds. */
export async function GET(_request: NextRequest, { params }: { params: Promise<Params> }) {
  const { club: slug, personId, requestId } = await params;
  const { supabase, club } = await requireMember(slug, HR_ROLES);

  const { data } = await supabase
    .from('signature_requests')
    .select('file_path')
    .eq('org_id', club.id)
    .eq('person_id', personId)
    .eq('id', requestId)
    .maybeSingle();
  if (!data?.file_path) return new NextResponse('Not found', { status: 404 });

  const { data: signed } = await supabase.storage.from('club-documents').createSignedUrl(data.file_path as string, 60);
  if (!signed) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.signedUrl, { status: 303 });
}
