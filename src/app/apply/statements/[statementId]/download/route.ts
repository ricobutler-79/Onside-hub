import { NextResponse, type NextRequest } from 'next/server';
import { requireApplicant } from '@/lib/auth';
import { profitStatementDownload } from '@/lib/profit-download';
import type { StatementSnapshot } from '@/lib/profit-share';

/**
 * A school contact's statement as a PDF. Row level security only returns their own site's
 * published statements that haven't been withdrawn, so anything else is "not found".
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ statementId: string }> }) {
  const { statementId } = await params;
  const { supabase } = await requireApplicant();
  if (!/^[0-9a-f-]{36}$/i.test(statementId)) return new NextResponse('Not found', { status: 404 });
  const { data } = await supabase.from('profit_statements')
    .select('version, published_at, amendment_reason, snapshot').eq('id', statementId).maybeSingle();
  const statement = data as { version: number; published_at: string; amendment_reason: string | null; snapshot: StatementSnapshot } | null;
  if (!statement) return new NextResponse('Not found', { status: 404 });
  return profitStatementDownload({
    snapshot: statement.snapshot, version: statement.version, publishedAt: statement.published_at, amendmentReason: statement.amendment_reason,
  });
}
