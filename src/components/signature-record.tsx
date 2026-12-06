// The document plus its signature block and evidence, as shown on signed copies.
import { DocumentText } from '@/components/document-text';
import { formatDateTime } from '@/lib/labels';
import type { SignatureRequest } from '@/lib/types';

export function SignatureRecord({ request, fileHref }: { request: SignatureRequest; fileHref: string }) {
  const r = request;
  return (
    <article className="signed-document">
      <header className="signed-document-head">
        <h2>{r.title}</h2>
        <p className="muted small">
          {r.legal_entity} · version {r.version}
        </p>
      </header>

      {r.body ? (
        <DocumentText text={r.body} />
      ) : (
        <p className="callout">
          This is a PDF document. <a href={fileHref} target="_blank" rel="noopener noreferrer">Open the PDF</a> to read it.
        </p>
      )}

      <section className="signature-block">
        <div>
          <h3>Employee</h3>
          {r.employee_signed_at ? (
            <>
              <p className="signature-name">{r.employee_name}</p>
              <p className="small muted">Signed electronically {formatDateTime(r.employee_signed_at)}</p>
            </>
          ) : (
            <p className="muted">Not signed yet</p>
          )}
        </div>
        {r.requires_countersign && (
          <div>
            <h3>For {r.legal_entity}</h3>
            {r.employer_signed_at ? (
              <>
                <p className="signature-name">{r.employer_name}</p>
                <p className="small muted">Signed electronically {formatDateTime(r.employer_signed_at)}</p>
              </>
            ) : (
              <p className="muted">Not signed yet</p>
            )}
          </div>
        )}
      </section>

      <section className="evidence small">
        <h3>Signature evidence</h3>
        <dl className="facts">
          <dt>Document fingerprint</dt>
          <dd className="mono">SHA-256 {r.document_sha256}</dd>
          <dt>Sent</dt>
          <dd>{formatDateTime(r.sent_at)}</dd>
          <dt>Employee agreed to</dt>
          <dd>“{r.employee_intent}”</dd>
          {r.employee_signed_at && (
            <>
              <dt>Employee device</dt>
              <dd>{[r.employee_ip, r.employee_user_agent].filter(Boolean).join(' · ') || 'Not recorded'}</dd>
            </>
          )}
          {r.employer_intent && (
            <>
              <dt>Employer agreed to</dt>
              <dd>“{r.employer_intent}”</dd>
            </>
          )}
          {r.closed_at && (
            <>
              <dt>{r.status === 'declined' ? 'Declined' : 'Withdrawn'}</dt>
              <dd>
                {formatDateTime(r.closed_at)}
                {r.closed_reason && ` — ${r.closed_reason}`}
              </dd>
            </>
          )}
        </dl>
      </section>
    </article>
  );
}
