import { NextResponse, type NextRequest } from 'next/server';
import { redirect } from 'next/navigation';
import { ADMIN_ROLES, requireMember, vaultOpenUntil, vaultUnlockPath } from '@/lib/auth';
import { restrictedDocuments } from '@/lib/labels';
import type { DocumentKind } from '@/lib/types';

type Params = { club: string; personId: string; documentId: string };

/**
 * Opens a document. Row level security decides whether this user may see the
 * record (identity, right-to-work and DBS documents are HR only). Those vault
 * documents also need the authenticator code entered in the last few minutes:
 * without it, HR are sent to enter it and come straight back. Every opening is
 * logged by log_document_open(), which checks access again; the storage policy
 * checks a third time before signing. The link expires after 60 seconds.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<Params> }) {
  const { club: slug, personId, documentId } = await params;
  const { supabase, club, mfaAt } = await requireMember(slug, ADMIN_ROLES);

  const { data: doc } = await supabase
    .from('documents')
    .select('id, kind, storage_path, file_name')
    .eq('org_id', club.id)
    .eq('person_id', personId)
    .eq('id', documentId)
    .maybeSingle();
  if (!doc) return new NextResponse('Not found', { status: 404 });

  const here = `/${club.slug}/people/${personId}/documents/${doc.id as string}`;
  if (restrictedDocuments.has(doc.kind as DocumentKind) && !vaultOpenUntil(mfaAt)) redirect(vaultUnlockPath(here));

  const { error: logError } = await supabase.rpc('log_document_open', { p_document: doc.id });
  if (logError) {
    if (logError.message.includes('authenticator code')) redirect(vaultUnlockPath(here));
    return new NextResponse('Not found', { status: 404 });
  }

  const { data, error } = await supabase.storage
    .from('people-documents')
    .createSignedUrl(doc.storage_path as string, 60, { download: doc.file_name as string });
  if (error || !data) return new NextResponse('Not found', { status: 404 });

  return NextResponse.redirect(data.signedUrl, { status: 303 });
}
