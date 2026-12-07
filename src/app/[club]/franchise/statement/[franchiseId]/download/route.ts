import { NextResponse, type NextRequest } from 'next/server';
import { requireFinance } from '@/lib/auth';
import { statementDownload, statementTransactions, statementWindows } from '@/lib/msf-download';
import type { Franchise, MsfLine } from '@/lib/types';

/**
 * A franchise's MSF statement for one month as a file (owner and finance access):
 *   ?month=2026-11&format=pdf    the branded statement
 *   ?month=2026-11&format=xlsx   the statement and every order, as an Excel workbook
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ club: string; franchiseId: string }> }) {
  const { club: slug, franchiseId } = await params;
  const { supabase, club } = await requireFinance(slug);
  const url = new URL(request.url);
  const month = url.searchParams.get('month') ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return new NextResponse('Choose a month', { status: 400 });
  if (!/^[0-9a-f-]{36}$/i.test(franchiseId)) return new NextResponse('Not found', { status: 404 });

  const [franchiseResult, linesResult] = await Promise.all([
    supabase.from('franchises').select('id, name').eq('org_id', club.id).eq('id', franchiseId).maybeSingle(),
    supabase.from('msf_lines').select('*').eq('org_id', club.id).eq('franchise_id', franchiseId).eq('month', `${month}-01`).order('setting_name'),
  ]);
  const franchise = franchiseResult.data as Pick<Franchise, 'id' | 'name'> | null;
  if (!franchise) return new NextResponse('Not found', { status: 404 });
  const lines = (linesResult.data ?? []) as MsfLine[];

  const [transactions, windows] = await Promise.all([
    statementTransactions(supabase, lines.map((l) => l.sales_month_id)),
    statementWindows(supabase, lines),
  ]);
  return statementDownload({ clubName: club.name, franchiseName: franchise.name, month, lines, transactions, windows }, url.searchParams.get('format'));
}
