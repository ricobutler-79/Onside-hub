import Link from 'next/link';
import { LinkPending } from '@/components/link-pending';
import { Check, FileText } from 'lucide-react';
import { DocumentText } from '@/components/document-text';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDate, templateKindLabels } from '@/lib/labels';
import { AUTO_FIELDS, placeholders } from '@/lib/starter-templates';
import type { DocumentTemplate } from '@/lib/types';
import { SubmitButton } from '@/components/submit-button';
import { STARTER_POLICIES, findPolicy } from '@/lib/starter-policies';
import { missingStarterDocuments } from '@/lib/starter-documents';
import { loadStarterDocuments, saveTextTemplate, setTemplateActive, uploadPolicyPdf } from './actions';

export const metadata = { title: 'Contracts & policies' };

const TABS = [
  { key: 'templates', label: 'Templates' },
  { key: 'write', label: 'Write a template' },
  { key: 'upload', label: 'Upload a PDF' },
] as const;
type Tab = (typeof TABS)[number]['key'];
const KINDS = ['contract', 'policy'] as const;
const KIND_PLURALS = { contract: 'Contracts', policy: 'Policies' } as const;

const fieldsNote = (body: string | null) => {
  const n = placeholders(body ?? '').filter((p) => !AUTO_FIELDS.has(p)).length;
  return n === 0 ? 'Text, nothing to fill in' : `${n} ${n === 1 ? 'field' : 'fields'} to fill in`;
};

export default async function DocumentsPage({ params, searchParams }: PageProps<{ club: string }>) {
  const { club: slug } = await params;
  const query = await searchParams;
  const { supabase, club, role, email, finance, operations } = await requireMember(slug, HR_ROLES);

  const { data } = await supabase
    .from('document_templates')
    .select('id, family_id, version, kind, title, body, file_path, requires_countersign, is_active, created_at')
    .eq('org_id', club.id)
    .order('title')
    .order('version', { ascending: false });
  const all = (data ?? []) as DocumentTemplate[];
  // One row per document family: its newest version.
  const latest = all.filter((t, i) => all.findIndex((x) => x.family_id === t.family_id) === i);
  const editing = latest.find((t) => t.family_id === param(query.edit));
  const previewing = all.find((t) => t.id === param(query.view));
  const hidden = <input type="hidden" name="club" value={club.slug} />;

  const requested = param(query.tab) as Tab | undefined;
  const tab: Tab = editing ? 'write' : TABS.some((t) => t.key === requested) ? requested! : 'templates';
  const kind = KINDS.find((k) => k === param(query.kind));
  const shown = kind ? latest.filter((t) => t.kind === kind) : latest;
  const count = (k: (typeof KINDS)[number]) => latest.filter((t) => t.kind === k && t.is_active).length;
  const switchedOff = latest.filter((t) => !t.is_active).length;
  const notAdded = missingStarterDocuments(latest.map((t) => t.title));

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="documents" root>
      <PageHeading
        eyebrow="Your team"
        title="Contracts & policies"
        description="Templates you send for e-signature. Changing one saves a new version; signed copies keep the exact wording that was signed."
      />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="summary-tiles">
        <Link className="summary-tile is-ready" href="?kind=contract">
          <span>Contracts in use</span>
          <strong>{count('contract')}</strong>
        </Link>
        <Link className="summary-tile is-ready" href="?kind=policy">
          <span>Policies in use</span>
          <strong>{count('policy')}</strong>
        </Link>
        <div className={`summary-tile${switchedOff > 0 ? ' is-warn' : ' is-good'}`}>
          <span>Switched off</span>
          <strong>{switchedOff}</strong>
        </div>
      </div>

      <nav className="tabs" aria-label="Contracts and policies sections">
        {TABS.map((t) => (
          <Link key={t.key} className="tab" href={t.key === 'templates' ? '?' : `?tab=${t.key}`} aria-current={t.key === tab ? 'page' : undefined}><LinkPending />
            {t.key === 'write' && editing ? 'New version' : t.label}
            {t.key === 'templates' && <span className="tab-count">{latest.length}</span>}
          </Link>
        ))}
      </nav>

      {tab === 'templates' && (
        <>
          <Panel title="Templates">
            {latest.length === 0 ? (
              <div className="empty">
                <p>No templates yet.</p>
                <form className="spaced-top" action={loadStarterDocuments}>
                  {hidden}
                  <button className="button accent" type="submit">Add Onside’s contracts and policies</button>
                </form>
              </div>
            ) : (
              <>
                <div className="filter-bar">
                  <nav className="chips" aria-label="Filter by type">
                    <Link className="chip" href="?" aria-current={!kind ? 'page' : undefined}>All</Link>
                    {KINDS.map((k) => (
                      <Link key={k} className="chip" href={`?kind=${k}`} aria-current={kind === k ? 'page' : undefined}>
                        {KIND_PLURALS[k]}
                      </Link>
                    ))}
                  </nav>
                </div>
                {shown.length === 0 ? (
                  <p className="empty">Nothing of this type yet.</p>
                ) : (
                  <table className="table">
                    <tbody>
                      {shown.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <Link href={`?view=${t.id}${kind ? `&kind=${kind}` : ''}#preview`}>{t.title}</Link>
                            <small>
                              {t.file_path ? 'PDF' : fieldsNote(t.body)}
                              {t.requires_countersign && ' · countersigned'} · saved {formatDate(t.created_at)}
                            </small>
                          </td>
                          <td>
                            <Pill tone={t.kind === 'contract' ? 'info' : 'neutral'}>{templateKindLabels[t.kind]}</Pill>
                            <small>v{t.version}{!t.is_active && ' · switched off'}</small>
                          </td>
                          <td>
                            <div className="button-row">
                              <Link className="button secondary small" href={`?edit=${t.family_id}`}>New version</Link>
                              <form action={setTemplateActive}>
                                {hidden}
                                <input type="hidden" name="template_id" value={t.id} />
                                <input type="hidden" name="active" value={t.is_active ? 'false' : 'true'} />
                                <button className="button secondary small" type="submit">{t.is_active ? 'Switch off' : 'Switch on'}</button>
                              </form>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {notAdded.length > 0 && (
                  <form className="panel-body" action={loadStarterDocuments}>
                    {hidden}
                    <p className="muted small">Not added yet: {notAdded.map((d) => d.title).join(', ')}.</p>
                    <button className="button secondary small" type="submit">Add {notAdded.length === 1 ? 'it' : 'them'}</button>
                  </form>
                )}
              </>
            )}
          </Panel>

          {previewing && (
            <section id="preview">
              <Panel
                title={`${previewing.title} (v${previewing.version})`}
                description="Preview, with placeholders unfilled."
                actions={<Link className="button secondary small" href={kind ? `?kind=${kind}` : '?'}>Close preview</Link>}
              >
                <div className="panel-body">
                  {previewing.body ? (
                    <DocumentText text={previewing.body} />
                  ) : (
                    <a className="button secondary small" href={`/${club.slug}/documents/${previewing.id}/file`} target="_blank" rel="noopener noreferrer">
                      <FileText size={14} aria-hidden="true" /> Open the PDF
                    </a>
                  )}
                </div>
              </Panel>
            </section>
          )}
        </>
      )}

      {tab === 'write' && (
        <Panel
          title={editing ? `New version of “${editing.title}”` : 'Write a new template'}
          description="Use {{placeholders}} for details you fill in when sending, e.g. {{role}} or {{start}}. {{name}}, {{firstName}}, {{club}} and {{today}} fill in automatically."
        >
          <form className="form panel-body" action={saveTextTemplate}>
            {hidden}
            {editing && <input type="hidden" name="family_id" value={editing.family_id} />}
            <div className="form-row">
              <Field label="Title"><input name="title" defaultValue={editing?.title} maxLength={160} required /></Field>
              <Field label="Type">
                <select name="kind" defaultValue={editing?.kind ?? 'contract'}>
                  <option value="contract">Contract (countersigned by HR)</option>
                  <option value="policy">Policy (employee acknowledges)</option>
                </select>
              </Field>
            </div>
            <Field label="Text" hint="“# ” starts a heading, “- ” a bullet point, and a blank line a new paragraph.">
              <textarea className="template-body" name="body" defaultValue={editing?.body ?? ''} maxLength={100000} required />
            </Field>
            <label className="checkbox">
              <input type="checkbox" name="requires_countersign" value="yes" defaultChecked={editing?.requires_countersign} />
              <span>Policies only: also needs signing by HR</span>
            </label>
            <div className="button-row">
              <button className="button accent" type="submit">{editing ? 'Save new version' : 'Save template'}</button>
              {editing && <Link className="button secondary" href="?">Cancel</Link>}
            </div>
          </form>
        </Panel>
      )}

      {tab === 'upload' && (
        <Panel title="Starter policies" description="The five every new starter signs. Upload each as a PDF, or add the Handbook, Covenant Agreement and Guidance as text from the Templates tab; candidates then sign them in the Onside portal.">
          <ul className="pol-slots">
            {STARTER_POLICIES.map((name) => {
              const have = findPolicy(name, latest.filter((t) => t.kind === 'policy' && t.is_active));
              return (
                <li key={name} className={have ? 'is-have' : undefined}>
                  <span className="pol-tick" aria-hidden="true">{have ? <Check size={14} /> : null}</span>
                  <div>
                    <strong>{name}</strong>
                    <small>{have ? `${have.file_path ? 'Uploaded' : 'Added as text'}, version ${have.version}` : 'Not added yet'}</small>
                  </div>
                  <form className="pol-upload" action={uploadPolicyPdf}>
                    {hidden}
                    <input type="hidden" name="title" value={name} />
                    {have && <input type="hidden" name="family_id" value={have.family_id} />}
                    <label className="visually-hidden" htmlFor={`pol-${name}`}>{name} PDF</label>
                    <input id={`pol-${name}`} name="file" type="file" accept="application/pdf,.pdf" required />
                    <SubmitButton className="button accent small" pendingText="Uploading…">{have ? 'Replace' : 'Upload'}</SubmitButton>
                  </form>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {tab === 'upload' && (
        <Panel title="Upload another policy PDF" description="E.g. Code of Conduct or Employee Handbook. Staff read it and sign to confirm.">
          <form className="form panel-body" action={uploadPolicyPdf}>
            {hidden}
            <div className="form-row">
              <Field label="Title"><input name="title" maxLength={160} required /></Field>
              <Field label="Replaces (optional)">
                <select name="family_id" defaultValue="">
                  <option value="">Nothing – it’s a new policy</option>
                  {latest.filter((t) => t.file_path).map((t) => (
                    <option key={t.family_id} value={t.family_id}>{t.title} (v{t.version})</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="PDF" hint="Up to 10 MB"><input name="file" type="file" accept="application/pdf,.pdf" required /></Field>
            <button className="button accent small" type="submit">Upload policy</button>
          </form>
        </Panel>
      )}
    </HubShell>
  );
}
