import { NextResponse, type NextRequest } from 'next/server';
import { requireApplicant } from '@/lib/auth';
import { isContext } from '@/lib/staff-observation';
import { staffObservationFileName, staffObservationPdf, type StaffObservationFile } from '@/lib/staff-observation-pdf';
import type { MyObservation } from '../../page';

/**
 * Staff: their own shared observation as a branded PDF. my_observations() returns only the signed-in
 * person's, with the observer's side only once it has been shared. Drawn each time, never kept as a file.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ observationId: string }> }) {
  const { observationId } = await params;
  const { supabase } = await requireApplicant();
  const { data } = await supabase.rpc('my_observations');
  const row = ((data ?? []) as MyObservation[]).find((o) => o.id === observationId && o.status === 'shared');
  if (!row || !isContext(row.context)) return new NextResponse('Not found', { status: 404 });

  const file: StaffObservationFile = {
    club: row.club,
    staff: `${row.first_name} ${row.last_name}`,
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
