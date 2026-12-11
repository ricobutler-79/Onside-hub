import { NextResponse, type NextRequest } from 'next/server';
import { redirect } from 'next/navigation';
import { HR_ROLES, requireMember, vaultOpenUntil, vaultUnlockPath } from '@/lib/auth';
import { referenceFileName, referencePdf, type ReferenceFile } from '@/lib/reference-pdf';
import type { RefereeRequest } from '@/lib/types';

type Row = RefereeRequest & {
  reviewed_at: string | null;
  reviewed_by: string | null;
  applications: { person_id: string; people: { first_name: string; last_name: string } | null; vacancies: { title: string } | null } | null;
};

const OUTCOME: Record<string, string> = {
  received: 'Waiting for HR review',
  concern: 'Concern raised by HR',
};

/**
 * A returned reference as a PDF, from the person's vault. HR only, with the authenticator code
 * entered in the last few minutes; log_reference_open() checks both again and records the opening
 * before anything is drawn. The PDF is made from the stored answers each time, never kept as a file.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ club: string; personId: string; referenceId: string }> }) {
  const { club: slug, personId, referenceId } = await params;
  const { supabase, club, mfaAt } = await requireMember(slug, HR_ROLES);
  const isId = (value: string) => /^[0-9a-f-]{36}$/i.test(value);
  if (!isId(personId) || !isId(referenceId)) return new NextResponse('Not found', { status: 404 });

  const here = `/${club.slug}/people/${personId}/references/${referenceId}`;
  if (!vaultOpenUntil(mfaAt)) redirect(vaultUnlockPath(here));

  const { data } = await supabase
    .from('referee_requests')
    .select('*, applications!inner ( person_id, people ( first_name, last_name ), vacancies ( title ) )')
    .eq('org_id', club.id)
    .eq('id', referenceId)
    .eq('applications.person_id', personId)
    .maybeSingle();
  const row = data as unknown as Row | null;
  if (!row?.response) return new NextResponse('Not found', { status: 404 });

  const { error: logError } = await supabase.rpc('log_reference_open', { p_reference: row.id });
  if (logError) {
    if (logError.message.includes('authenticator code')) redirect(vaultUnlockPath(here));
    return new NextResponse('Not found', { status: 404 });
  }

  const person = row.applications?.people;
  const file: ReferenceFile = {
    club: club.name,
    candidate: person ? `${person.first_name} ${person.last_name}` : 'Applicant',
    role: row.applications?.vacancies?.title ?? null,
    referee: { name: row.referee_name, email: row.referee_email, organisation: row.referee_org, relationship: row.relationship },
    sentAt: row.sent_at,
    receivedAt: row.received_at,
    outcome: row.status === 'verified'
      ? (row.reviewed_by ? 'Verified by HR' : 'Verified automatically when the referee sent it')
      : (OUTCOME[row.status] ?? 'Received'),
    reviewedAt: row.status === 'verified' || row.status === 'concern' ? row.reviewed_at : null,
    reviewNotes: row.review_notes,
    response: row.response,
  };
  return new NextResponse(new Uint8Array(referencePdf(file)), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${referenceFileName(file)}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
