import { NextResponse, type NextRequest } from 'next/server';
import { requireFinance } from '@/lib/auth';
import { profitStatementDownload } from '@/lib/profit-download';
import type { StatementSnapshot } from '@/lib/profit-share';
import type { ProfitStatementRow } from '@/lib/types';

/** A published statement as a PDF, for owner and finance. A withdrawn one is marked as such. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ club: string; statementId: string }> }) {
  const { club: slug, statementId } = await params;
  const { supabase, club } = await requireFinance(slug);
  if (!/^[0-9a-f-]{36}$/i.test(statementId)) return new NextResponse('Not found', { status: 404 });
  const { data } = await supabase.from('profit_statements').select('*').eq('org_id', club.id).eq('id', statementId).maybeSingle();
  const statement = data as (ProfitStatementRow & { snapshot: StatementSnapshot }) | null;
  if (!statement) return new NextResponse('Not found', { status: 404 });
  return profitStatementDownload({
    snapshot: statement.snapshot, version: statement.version, publishedAt: statement.published_at,
    amendmentReason: statement.amendment_reason, mark: statement.withdrawn_at ? 'Withdrawn' : undefined,
  });
}
