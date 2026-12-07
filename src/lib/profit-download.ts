import 'server-only';
import { NextResponse } from 'next/server';
import { profitStatementFileName, profitStatementPdf, type StatementFile } from './profit-pdf';

/** A published profit share statement as a PDF download. */
export function profitStatementDownload(file: StatementFile): NextResponse {
  return new NextResponse(new Uint8Array(profitStatementPdf(file)), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${profitStatementFileName(file)}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
