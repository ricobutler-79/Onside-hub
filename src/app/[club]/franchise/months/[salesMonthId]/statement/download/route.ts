import { NextResponse, type NextRequest } from 'next/server';
import { requireFinance } from '@/lib/auth';
import { statementDownload, statementTransactions, statementWindows } from '@/lib/msf-download';
import type { MsfLine } from '@/lib/types';

/** One setting's MSF statement for one month as a file: ?format=pdf or ?format=xlsx (owner and finance access). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ club: string; salesMonthId: string }> }) {
  const { club: slug, salesMonthId } = await params;
  const { supabase, club } = await requireFinance(slug);
  if (!/^[0-9a-f-]{36}$/i.test(salesMonthId)) return new NextResponse('Not found', { status: 404 });

  const { data } = await supabase.from('msf_lines').select('*').eq('org_id', club.id).eq('sales_month_id', salesMonthId).maybeSingle();
  const line = data as MsfLine | null;
  if (!line) return new NextResponse('Not found', { status: 404 });

  const [transactions, windows] = await Promise.all([
    statementTransactions(supabase, [line.sales_month_id]),
    statementWindows(supabase, [line]),
  ]);
  return statementDownload(
    { clubName: club.name, franchiseName: line.franchise_name, month: line.month.slice(0, 7), lines: [line], transactions, windows },
    new URL(request.url).searchParams.get('format'),
  );
}
