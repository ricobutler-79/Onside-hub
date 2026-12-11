import { NextResponse, type NextRequest } from 'next/server';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { isContext, type Overall, type StaffRatings } from '@/lib/staff-observation';
import { staffObservationFileName, staffObservationPdf, type StaffObservationFile } from '@/lib/staff-observation-pdf';

type Row = {
  context: string; status: string; observed_on: string | null; setting: string | null; year_group: string | null; activity: string | null;
  observer: string | null; ratings: StaffRatings | null; overall: Overall | null; went_well: string | null; next_steps: string | null;
  self_strengths: string[] | null; self_improve: string | null; self_note: string | null;
  reply_well: string | null; reply_help: string | null; read_at: string | null; discussed_at: string | null;
  people: { first_name: string; last_name: string } | null;
};

/**
 * A shared staff observation as a branded PDF. HR managers and the owner only (row level security
 * decides what comes back). Drawn from the stored answers each time, never kept as a file.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ club: string; personId: string; observationId: string }> }) {
  const { club: slug, personId, observationId } = await params;
  const { supabase, club } = await requireMember(slug, HR_ROLES);
  const isId = (value: string) => /^[0-9a-f-]{36}$/i.test(value);
  if (!isId(personId) || !isId(observationId)) return new NextResponse('Not found', { status: 404 });

  const { data } = await supabase.from('staff_observations')
    .select('*, people ( first_name, last_name )')
    .eq('org_id', club.id).eq('person_id', personId).eq('id', observationId).eq('status', 'shared').maybeSingle();
  const row = data as unknown as Row | null;
  if (!row?.people || !isContext(row.context)) return new NextResponse('Not found', { status: 404 });

  const file: StaffObservationFile = {
    club: club.name,
    staff: `${row.people.first_name} ${row.people.last_name}`,
    context: row.context,
    observedOn: row.observed_on, setting: row.setting, yearGroup: row.year_group, activity: row.activity, observer: row.observer,
    ratings: row.ratings ?? {}, overall: row.overall, wentWell: row.went_well, nextSteps: row.next_steps,
    selfStrengths: row.self_strengths ?? [], selfImprove: row.self_improve, selfNote: row.self_note,
    replyWell: row.reply_well, replyHelp: row.reply_help, readAt: row.read_at, discussedAt: row.discussed_at,
  };
  return new NextResponse(new Uint8Array(staffObservationPdf(file)), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${staffObservationFileName(file)}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
