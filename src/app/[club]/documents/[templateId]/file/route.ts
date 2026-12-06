import { NextResponse, type NextRequest } from 'next/server';
import { HR_ROLES, requireMember } from '@/lib/auth';

/** Opens a policy PDF template (HR). The link expires after 60 seconds. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ club: string; templateId: string }> }) {
  const { club: slug, templateId } = await params;
  const { supabase, club } = await requireMember(slug, HR_ROLES);

  const { data } = await supabase
    .from('document_templates')
    .select('file_path')
    .eq('org_id', club.id)
    .eq('id', templateId)
    .maybeSingle();
  if (!data?.file_path) return new NextResponse('Not found', { status: 404 });

  const { data: signed } = await supabase.storage.from('club-documents').createSignedUrl(data.file_path as string, 60);
  if (!signed) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.signedUrl, { status: 303 });
}
