import { NextResponse, type NextRequest } from 'next/server';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { recordChecks } from '@/lib/central-record';
import { csvCell } from '@/lib/csv';
import { checkStatusLabels, formatDate, personStatusLabels, scrPurposeLabels, workAreaLabels } from '@/lib/labels';
import type { CentralRecordRow } from '@/lib/types';

/**
 * CSV download of the central record (HR managers and owners), laid out like a
 * single central record: who the person is, then for each check whether it was
 * done, the date, the evidence or certificate number, and who verified it.
 * csvCell() protects against spreadsheet formula injection.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ club: string }> }) {
  const { club: slug } = await params;
  const { supabase, club } = await requireMember(slug, HR_ROLES);

  const [recordResult, qualificationsResult, exemptionsResult] = await Promise.all([
    supabase.from('central_record').select('*').eq('org_id', club.id).neq('status', 'applicant')
      .order('last_name').order('first_name'),
    supabase.from('qualifications').select('person_id, category, title, level, completed_on, expires_on, no_expiry')
      .eq('org_id', club.id),
    supabase.from('passport_exemptions').select('person_id, item').eq('org_id', club.id),
  ]);
  if (recordResult.error) return new NextResponse('Could not create the export', { status: 500 });

  type Qualification = {
    person_id: string; category: string | null; title: string; level: string | null;
    completed_on: string | null; expires_on: string | null; no_expiry: boolean;
  };
  const qualifications = (qualificationsResult.data ?? []) as Qualification[];
  const exemptions = (exemptionsResult.data ?? []) as { person_id: string; item: string }[];
  const today = new Date().toISOString().slice(0, 10);
  const date = (value: string | null | undefined) => (value ? formatDate(value) : '');

  // Who it's for decides what's in it: a school gets only its own setting, without home addresses or dates of birth.
  const forParam = request.nextUrl.searchParams.get('for') ?? 'internal';
  const purpose = forParam in scrPurposeLabels ? forParam : 'internal';
  const setting = (request.nextUrl.searchParams.get('setting') ?? '').slice(0, 120).trim();
  if (purpose === 'school' && !setting) return new NextResponse('Choose the school’s setting first', { status: 400 });
  const personal = purpose !== 'school';

  const rows = ((recordResult.data ?? []) as CentralRecordRow[]).filter((r) => !setting || r.setting === setting).map((r) => {
    const held = qualifications.filter((q) => q.person_id === r.person_id);
    const checks = recordChecks(r, held, exemptions.filter((e) => e.person_id === r.person_id).map((e) => e.item), today, formatDate);
    return { r, checks, held };
  });

  const checkHeaders = (rows[0]?.checks ?? []).flatMap((c) => [c.full, `${c.full}: date`, `${c.full}: evidence or details`, `${c.full}: verified by`]);
  const header = [
    'Surname', 'First name', 'Date of birth', 'Home address', 'Role', 'Work area', 'Setting', 'Status', 'Start date',
    ...checkHeaders,
    'Qualifications held', 'Next review',
  ];

  const { error: logError } = await supabase.rpc('log_central_record_export', {
    p_org: club.id, p_purpose: purpose, p_setting: setting || null, p_format: 'csv', p_count: rows.length,
  });
  if (logError) return new NextResponse('Could not create the export', { status: 500 });

  const lines = [
    header.map(csvCell).join(','),
    ...rows.map(({ r, checks, held }) => [
      r.last_name, r.first_name, personal ? date(r.date_of_birth) : 'Not shared', personal ? r.home_address ?? '' : 'Not shared', r.job_title ?? '',
      r.work_area ? workAreaLabels[r.work_area] : '', r.setting ?? '', personStatusLabels[r.status], date(r.start_date),
      ...checks.flatMap((c) => [checkStatusLabels[c.status], date(c.date), c.detail ?? '', c.by ?? '']),
      held.map((q) => [q.title, q.level, q.completed_on && formatDate(q.completed_on)].filter(Boolean).join(', ')).join('; '),
      date(r.next_review_on),
    ].map(csvCell).join(',')),
  ];

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(`﻿${lines.join('\r\n')}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="central-record-${club.slug}-${stamp}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
