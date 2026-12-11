import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { referenceFileName, referencePdf, type ReferenceFile } from '@/lib/reference-pdf';
import type { RefereeRequest } from '@/lib/types';

type Row = RefereeRequest & {
  reviewed_at: string | null;
  reviewed_by: string | null;
  applications: { people: { first_name: string; last_name: string } | null; vacancies: { title: string } | null } | null;
};

const OUTCOME: Record<string, string> = {
  received: 'Waiting for HR review',
  concern: 'Concern raised by HR',
};

/** A returned reference as a PDF, for the people who can already read it (row level security decides). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ club: string; applicationId: string; referenceId: string }> }) {
  const { club: slug, applicationId, referenceId } = await params;
  const { supabase, club } = await requireMember(slug, ADMIN_ROLES);
  const isId = (value: string) => /^[0-9a-f-]{36}$/i.test(value);
  if (!isId(applicationId) || !isId(referenceId)) return new NextResponse('Not found', { status: 404 });

  const { data } = await supabase
    .from('referee_requests')
    .select('*, applications ( people ( first_name, last_name ), vacancies ( title ) )')
    .eq('org_id', club.id)
    .eq('application_id', applicationId)
    .eq('id', referenceId)
    .maybeSingle();
  const row = data as unknown as Row | null;
  if (!row?.response) return new NextResponse('Not found', { status: 404 });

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
