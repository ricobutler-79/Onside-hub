import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';

type Params = { club: string; personId: string; documentId: string };

/**
 * Opens a document. Row level security decides whether this user may see the
 * record (identity, right-to-work and DBS documents are HR only); the storage
 * policy checks again before signing. The link expires after 60 seconds.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<Params> }) {
  const { club: slug, personId, documentId } = await params;
  const { supabase, club } = await requireMember(slug, ADMIN_ROLES);

  const { data: doc } = await supabase
    .from('documents')
    .select('storage_path, file_name')
    .eq('org_id', club.id)
    .eq('person_id', personId)
    .eq('id', documentId)
    .maybeSingle();
  if (!doc) return new NextResponse('Not found', { status: 404 });

  const { data, error } = await supabase.storage
    .from('people-documents')
    .createSignedUrl(doc.storage_path as string, 60, { download: doc.file_name as string });
  if (error || !data) return new NextResponse('Not found', { status: 404 });

  return NextResponse.redirect(data.signedUrl, { status: 303 });
}
