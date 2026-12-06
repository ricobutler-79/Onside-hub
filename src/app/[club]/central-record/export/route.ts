import { NextResponse, type NextRequest } from 'next/server';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { csvCell } from '@/lib/csv';
import type { CentralRecordRow } from '@/lib/types';

/**
 * CSV download of the central record (HR managers and owners).
 * csvCell() protects against spreadsheet formula injection.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ club: string }> }) {
  const { club: slug } = await params;
  const { supabase, club } = await requireMember(slug, HR_ROLES);

  const { data, error } = await supabase
    .from('central_record')
    .select('*')
    .eq('org_id', club.id)
    .neq('status', 'applicant')
    .order('last_name');
  if (error) return new NextResponse('Could not create the export', { status: 500 });

  const columns: [keyof CentralRecordRow, string][] = [
    ['first_name', 'First name'],
    ['last_name', 'Last name'],
    ['status', 'Status'],
    ['setting', 'Setting'],
    ['start_date', 'Start date'],
    ['identity_status', 'Identity'],
    ['identity_checked_on', 'Identity checked'],
    ['right_to_work_status', 'Right to work'],
    ['right_to_work_checked_on', 'Right to work checked'],
    ['dbs_status', 'DBS'],
    ['dbs_checked_on', 'DBS checked'],
    ['dbs_certificate', 'DBS certificate'],
    ['barred_list_status', 'Barred list'],
    ['barred_list_checked_on', 'Barred list checked'],
    ['overseas_status', 'Overseas'],
    ['qualifications_status', 'Qualifications'],
    ['disqualification_status', 'Disqualification'],
    ['safeguarding_training_on', 'Safeguarding training'],
    ['first_aid_on', 'Paediatric first aid'],
    ['next_review_on', 'Next review'],
  ];

  const lines = [
    columns.map(([, label]) => csvCell(label)).join(','),
    ...((data ?? []) as CentralRecordRow[]).map((row) =>
      columns.map(([key]) => csvCell(row[key])).join(','),
    ),
  ];

  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(`﻿${lines.join('\r\n')}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="central-record-${club.slug}-${date}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
