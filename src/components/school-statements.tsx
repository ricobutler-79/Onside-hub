// What a school contact lands on: the latest published statement and the year so far, then every
// published month. Shared by the school's portal and by the hub's "View as the school" page, so
// finance sees exactly what the school does.
import Link from 'next/link';
import { Panel } from '@/components/ui';
import { formatDate, formatMonth, formatPounds } from '@/lib/labels';
import { yearLabel } from '@/lib/report-charts';

export type SchoolStatementRow = { id: string; month: string; version: number; school_share_pence: number; published_at: string; site: string };

export function SchoolStatements({ statements, yearSoFar, statementHref, pdfHref, reportHref, draft = false, draftLabel = 'Not published yet' }: {
  /** Current, unwithdrawn published statements, newest first. */
  statements: SchoolStatementRow[];
  /** From profit_share_report: the year the newest statement falls in, and the share so far. */
  yearSoFar?: { year_start: number; school_share_to_date_pence: number };
  statementHref: (id: string) => string;
  /** Left out in a preview: there is no PDF or report until a month is published. */
  pdfHref?: (id: string) => string;
  reportHref?: string;
  /** Finance's preview of months that are not published yet. */
  draft?: boolean;
  /** How an unpublished month is described to whoever is looking. */
  draftLabel?: string;
}) {
  const latest = statements[0];
  return (
    <>
      {latest && (
        <section className="sch" aria-label="Latest statement">
          <div className="sch-latest">
            <p>{latest.site} · {draft ? 'latest draft' : 'latest statement'}</p>
            <h2>{formatMonth(latest.month)}</h2>
            <p>{draft ? draftLabel : `Issued ${formatDate(latest.published_at)}${latest.version > 1 ? ` · revised (v${latest.version})` : ''}`}</p>
          </div>
          <dl className="sch-figures">
            <div><dt>School’s share for the month</dt><dd>{formatPounds(latest.school_share_pence)}</dd></div>
            {yearSoFar && <div><dt>School’s share so far in {yearLabel(Number(yearSoFar.year_start))}</dt><dd>{formatPounds(yearSoFar.school_share_to_date_pence)}</dd></div>}
          </dl>
          <div className="sch-actions">
            <Link className="button danger" href={statementHref(latest.id)}>Open {formatMonth(latest.month)}</Link>
            {pdfHref && <a className="button secondary" href={pdfHref(latest.id)} download>Download PDF</a>}
            {reportHref && <Link className="button secondary" href={reportHref}>Report for governors</Link>}
          </div>
        </section>
      )}
      {statements.length > 0 && (
        <Panel title={draft ? 'Drafts' : 'All statements'} description={draft ? 'Newest first. Open one to read it.' : 'Newest first. Open one to read it, or download it as a PDF.'}>
          <table className="table">
            <tbody>
              {statements.map((st) => (
                <tr key={st.id}>
                  <td>
                    <Link href={statementHref(st.id)}>{st.site} · {formatMonth(st.month)}</Link>
                    <small>{draft ? draftLabel : `Issued ${formatDate(st.published_at)}${st.version > 1 ? ` · revised (v${st.version})` : ''}`}</small>
                  </td>
                  <td>School share <strong>{formatPounds(st.school_share_pence)}</strong></td>
                  {pdfHref && <td><a className="button secondary small" href={pdfHref(st.id)} download>PDF</a></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}
