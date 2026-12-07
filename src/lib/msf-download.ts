import 'server-only';
import { NextResponse } from 'next/server';
import type { requireFinance } from './auth';
import { statementFileName, statementPdf, statementWorkbook } from './msf-files';
import type { SettingWindow, StatementData } from './msf';
import type { MsfLine, SalesLineRow } from './types';

type Client = Awaited<ReturnType<typeof requireFinance>>['supabase'];

const LINE_COLUMNS = 'id, sales_month_id, kind, entry_id, order_no, reference, customer, payment_method, occurred_on, amount_pence, excluded, excluded_reason';

/** Every sales line for the given setting months (read a page at a time, so nothing is cut off). */
export async function statementTransactions(supabase: Client, monthIds: string[]): Promise<Map<string, SalesLineRow[]>> {
  const transactions = new Map<string, SalesLineRow[]>();
  const size = 1000;
  for (let from = 0; monthIds.length && from < 100_000; from += size) {
    const { data, error } = await supabase.from('sales_lines').select(LINE_COLUMNS)
      .in('sales_month_id', monthIds).order('occurred_on').order('id').range(from, from + size - 1);
    if (error) throw new Error('The statement’s orders couldn’t be read.');
    const rows = (data ?? []) as (SalesLineRow & { sales_month_id: string })[];
    for (const row of rows) transactions.set(row.sales_month_id, [...(transactions.get(row.sales_month_id) ?? []), row]);
    if (rows.length < size) break;
  }
  return transactions;
}

/** The dates each setting counts from and to. */
export async function statementWindows(supabase: Client, lines: MsfLine[]): Promise<Map<string, SettingWindow>> {
  if (!lines.length) return new Map();
  const { data } = await supabase.from('franchise_settings').select('id, starts_on, ends_on').in('id', lines.map((l) => l.setting_id));
  return new Map(((data ?? []) as ({ id: string } & SettingWindow)[]).map((w) => [w.id, w]));
}

/** The statement as a PDF or Excel download. */
export function statementDownload(data: StatementData, format: string | null): NextResponse {
  if (format !== 'pdf' && format !== 'xlsx') return new NextResponse('Choose pdf or xlsx', { status: 400 });
  const body = format === 'pdf' ? statementPdf(data) : statementWorkbook(data);
  const name = statementFileName(data, format);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      'Content-Type': format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
