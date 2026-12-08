// "Files they've sent" panel on the staff application page: open each file, then accept it or
// send it back with a note. Accepting a file never verifies a check; that stays a separate step.
import Link from 'next/link';
import { Check, FileText, Lock, RotateCcw } from 'lucide-react';
import { Field, Panel, Pill } from '@/components/ui';
import { reviewLabels, type ApplicantFile } from '@/lib/applicant-files';
import { documentKindLabels, formatDate, restrictedDocuments } from '@/lib/labels';
import { reviewApplicantFile } from '../applicant-actions';

export function ApplicantFilesPanel({
  hidden,
  files,
  firstName,
  openHref,
  hr,
}: {
  hidden: React.ReactNode;
  files: ApplicantFile[];
  firstName: string;
  /** Builds the link that opens a file (the documents route logs every opening). */
  openHref: (documentId: string) => string;
  hr: boolean;
}) {
  const waiting = files.filter((f) => f.review_status === 'waiting').length;
  return (
    <div id="files">
      <Panel
        title={waiting ? `${waiting} file${waiting === 1 ? '' : 's'} to check` : `Files from ${firstName}`}
        description="Open each one, then accept it or send it back. Accepting a file doesn’t verify a check."
      >
        {files.length === 0 ? (
          <p className="empty">
            Nothing yet. {firstName} can send a CV, photo ID, right to work and qualifications from their portal
            {hr ? '.' : '. ID and right-to-work files are shown to HR only.'}
          </p>
        ) : (
          <ul className="rv-list">
            {files.map((file) => {
              const status = reviewLabels[file.review_status];
              const vault = restrictedDocuments.has(file.kind);
              return (
                <li key={file.id} className={`rv-item is-${file.review_status}`}>
                  <span className="rv-icon">{vault ? <Lock size={17} aria-hidden="true" /> : <FileText size={17} aria-hidden="true" />}</span>
                  <div className="rv-main">
                    <strong>{documentKindLabels[file.kind]}</strong>
                    <Link href={openHref(file.id)} prefetch={false}>{file.file_name}</Link>
                    <small>Sent {formatDate(file.uploaded_at)}{vault ? ' · needs your authenticator code to open' : ''}</small>
                    {file.review_status === 'returned' && file.review_note && <small className="rv-note">You asked: {file.review_note}</small>}
                  </div>
                  <Pill tone={status.tone}>{file.review_status === 'waiting' ? 'To check' : file.review_status === 'returned' ? 'Sent back' : status.label}</Pill>
                  {file.review_status === 'waiting' && (
                    <div className="rv-actions">
                      <form action={reviewApplicantFile}>
                        {hidden}
                        <input type="hidden" name="document_id" value={file.id} />
                        <input type="hidden" name="decision" value="accepted" />
                        <button className="button accent small" type="submit"><Check size={15} aria-hidden="true" /> Accept</button>
                      </form>
                      <details className="rv-back">
                        <summary className="button secondary small"><RotateCcw size={14} aria-hidden="true" /> Send back</summary>
                        <form className="form" action={reviewApplicantFile}>
                          {hidden}
                          <input type="hidden" name="document_id" value={file.id} />
                          <input type="hidden" name="decision" value="returned" />
                          <Field label="What do you need instead?" hint={`${firstName} will see this on their page.`}>
                            <input name="note" maxLength={500} placeholder="e.g. Too dark to read, please retake it in daylight" required />
                          </Field>
                          <button className="button secondary small" type="submit">Send back with this note</button>
                        </form>
                      </details>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
