import { NextResponse, type NextRequest } from 'next/server';
import { requireFinance } from '@/lib/auth';
import { PERIOD, payrollCsv, type HolidayCsvLine, type PayrollCsvLine } from '@/lib/rota';

/** The payroll handover file: confirmed shifts and holiday pay for ?period=YYYY-MM (owner and finance access). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ club: string }> }) {
  const { club: slug } = await params;
  const { supabase, club } = await requireFinance(slug);
  const period = new URL(request.url).searchParams.get('period') ?? '';
  if (!PERIOD.test(period)) return new NextResponse('Choose a pay period', { status: 400 });

  // A period can hold more confirmed shifts than one request returns, so read them in pages.
  const data: PayrollCsvLine[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page } = await supabase.from('payroll_lines')
      .select('person_name, shift_date, site_name, label, basis, hourly_pence, worked_minutes, break_minutes, amount_pence, reason')
      .eq('org_id', club.id).eq('period', period).eq('decision', 'confirmed')
      .order('shift_date').order('shift_id').range(from, from + 999);
    data.push(...((page ?? []) as PayrollCsvLine[]));
    if (!page || page.length < 1000) break;
  }
  const [{ data: holiday }] = await Promise.all([
    supabase.from('holiday_pay_lines')
      .select('person_name, method, rate_bp, from_period, to_period, earnings_pence, holiday_pence')
      .eq('org_id', club.id).eq('period', period),
  ]);
  return new NextResponse(payrollCsv(period, data, (holiday ?? []) as HolidayCsvLine[]), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="payroll-${club.slug}-${period}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
