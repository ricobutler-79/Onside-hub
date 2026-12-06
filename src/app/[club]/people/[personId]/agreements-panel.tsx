// "Contracts & policies" panel on a person's record (HR managers and owners).
import Link from 'next/link';
import { Send } from 'lucide-react';
import { Field, Panel, Pill } from '@/components/ui';
import { formatDate, signatureStatus } from '@/lib/labels';
import { AUTO_FIELDS, fieldLabels, placeholders } from '@/lib/starter-templates';
import type { DocumentTemplate, SignatureRequest } from '@/lib/types';
import { sendDocument } from '../agreement-actions';

type ApplicationOption = { id: string; label: string };

export function AgreementsPanel({
  clubSlug,
  personId,
  requests,
  templates,
  chosen,
  applications,
}: {
  clubSlug: string;
  personId: string;
  requests: Pick<SignatureRequest, 'id' | 'title' | 'version' | 'status' | 'sent_at'>[];
  templates: Pick<DocumentTemplate, 'id' | 'title' | 'kind' | 'body' | 'version'>[];
  chosen: Pick<DocumentTemplate, 'id' | 'title' | 'kind' | 'body' | 'version'> | undefined;
  applications: ApplicationOption[];
}) {
  const base = `/${clubSlug}/people/${personId}`;
  const toFill = chosen?.body ? placeholders(chosen.body).filter((p) => !AUTO_FIELDS.has(p)) : [];

  return (
    <section className="panel" id="agreements">
      <div className="panel-head">
        <div>
          <h2>Contracts & policies</h2>
          <p>Sent for e-signature through their applicant portal.</p>
        </div>
      </div>

      {requests.length > 0 && (
        <table className="table">
          <tbody>
            {requests.map((r) => {
              const status = signatureStatus(r.status);
              return (
                <tr key={r.id}>
                  <td>
                    <Link href={`${base}/agreements/${r.id}`}>{r.title}</Link>
                    <small>v{r.version} · sent {formatDate(r.sent_at)}</small>
                  </td>
                  <td><Pill tone={status.tone}>{status.label}</Pill></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="panel-body">
        {templates.length === 0 ? (
          <p className="muted small">
            No templates yet. <Link href={`/${clubSlug}/documents`}>Set up contracts and policies</Link>.
          </p>
        ) : !chosen ? (
          <form className="button-row" method="get" action={`${base}#agreements`}>
            <input type="hidden" name="tab" value="documents" />
            <label className="visually-hidden" htmlFor="send">Document</label>
            <select id="send" name="send" required defaultValue="">
              <option value="" disabled>Choose a document to send…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.title} (v{t.version})</option>
              ))}
            </select>
            <button className="button secondary small" type="submit">Next</button>
          </form>
        ) : (
          <form className="form" action={sendDocument}>
            <input type="hidden" name="club" value={clubSlug} />
            <input type="hidden" name="person_id" value={personId} />
            <input type="hidden" name="template_id" value={chosen.id} />
            <p className="small"><strong>{chosen.title}</strong> (v{chosen.version})</p>
            {toFill.map((key) => {
              const meta = fieldLabels[key] ?? { label: key.replace(/([A-Z])/g, ' $1').replace(/^\w/, (c) => c.toUpperCase()) };
              return (
                <Field key={key} label={meta.label} hint={meta.hint}>
                  {meta.long ? (
                    <textarea name={`field.${key}`} maxLength={500} required />
                  ) : (
                    <input name={`field.${key}`} maxLength={500} required />
                  )}
                </Field>
              );
            })}
            {applications.length > 0 && (
              <Field label="Part of recruitment" hint="Signing ticks the matching recruitment step.">
                <select name="application_id" defaultValue={applications[0]?.id}>
                  <option value="">Not linked</option>
                  {applications.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                </select>
              </Field>
            )}
            <p className="small muted">Name, first name, club and today’s date are filled in automatically.</p>
            <div className="button-row">
              <button className="button accent small" type="submit">
                <Send size={14} aria-hidden="true" /> Send for signature
              </button>
              <Link className="button secondary small" href={`${base}?tab=documents#agreements`}>Cancel</Link>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
