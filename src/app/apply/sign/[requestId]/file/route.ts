import { NextResponse, type NextRequest } from 'next/server';
import { requireApplicant } from '@/lib/auth';

/**
 * Opens a PDF policy sent to the signed-in person. Row level security and the
 * storage policy only allow files from their own signature requests.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params;
  const { supabase } = await requireApplicant();

  const { data } = await supabase.from('signature_requests').select('file_path').eq('id', requestId).maybeSingle();
  if (!data?.file_path) return new NextResponse('Not found', { status: 404 });

  const { data: signed } = await supabase.storage.from('club-documents').createSignedUrl(data.file_path as string, 60);
  if (!signed) return new NextResponse('Not found', { status: 404 });
  return NextResponse.redirect(signed.signedUrl, { status: 303 });
}
