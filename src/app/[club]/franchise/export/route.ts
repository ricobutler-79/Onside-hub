import { NextResponse, type NextRequest } from 'next/server';
import { requireFinance } from '@/lib/auth';
import { csvFile, poundsCell } from '@/lib/csv';
import type { MsfLine, SalesLineRow } from '@/lib/types';

/**
 * CSV downloads for a month (owner and finance access):
 *   ?month=2026-11              MSF summary, one row per setting
 *   ?month=2026-11&detail=lines every order and refund behind it
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ club: string }> }) {
  const { club: slug } = await params;
  const { supabase, club } = await requireFinance(slug);
  const url = new URL(request.url);
  const month = url.searchParams.get('month') ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return new NextResponse('Choose a month', { status: 400 });

  const { data } = await supabase.from('msf_lines').select('*').eq('org_id', club.id).eq('month', `${month}-01`)
    .order('franchise_name').order('setting_name');
  const summary = (data ?? []) as MsfLine[];

  let body: string;
  if (url.searchParams.get('detail') === 'lines') {
    const ids = summary.map((s) => s.sales_month_id);
    const { data: lineRows } = ids.length
      ? await supabase.from('sales_lines').select('*, sales_month_id').in('sales_month_id', ids).order('occurred_on')
      : { data: [] };
    const bySetting = new Map(summary.map((s) => [s.sales_month_id, s]));
    body = csvFile(
      ['Franchise', 'Setting', 'Type', 'Date', 'Order', 'Entry', 'Reference', 'Name', 'Payment', 'Amount (£)', 'Left out', 'Reason'],
      ((lineRows ?? []) as (SalesLineRow & { sales_month_id: string })[]).map((l) => {
        const s = bySetting.get(l.sales_month_id);
        return [s?.franchise_name, s?.setting_name, l.kind, l.occurred_on, l.order_no, l.entry_id ?? '', l.reference,
          l.customer, l.payment_method, poundsCell(l.amount_pence), l.excluded ? 'Yes' : '', l.excluded_reason ?? ''];
      }),
    );
  } else {
    body = csvFile(
      ['Franchise', 'Setting', 'Month', 'Orders', 'Sales (£)', 'Refunds - evidence only (£)', 'MSF rate (%)', 'Exempt', 'MSF (£)', 'Orders up to'],
      summary.map((s) => [s.franchise_name, s.setting_name, month, s.order_count, poundsCell(s.sales_pence),
        poundsCell(s.refund_pence), s.rate_percent ?? '', s.msf_exempt ? 'Yes' : '', poundsCell(s.fee_pence), s.through ?? '']),
    );
  }

  const name = `msf-${club.slug}-${month}${url.searchParams.get('detail') === 'lines' ? '-details' : ''}.csv`;
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
