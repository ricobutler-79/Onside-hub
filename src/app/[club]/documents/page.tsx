import Link from 'next/link';
import { FileText } from 'lucide-react';
import { DocumentText } from '@/components/document-text';
import { HubShell } from '@/components/hub-shell';
import { Field, Flash, PageHeading, Panel, Pill, param, type PageProps } from '@/components/ui';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { formatDate, templateKindLabels } from '@/lib/labels';
import { AUTO_FIELDS, placeholders } from '@/lib/starter-templates';
import type { DocumentTemplate } from '@/lib/types';
import { loadStarterContracts, saveTextTemplate, setTemplateActive, uploadPolicyPdf } from './actions';

export const metadata = { title: 'Contracts & policies' };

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

  return (
    <HubShell club={club} role={role} email={email} finance={finance} operations={operations} section="documents">
      <PageHeading
        eyebrow="Recruitment & People"
        title="Contracts & policies"
        description="Templates you send for e-signature. Changing one saves a new version; signed copies keep the exact wording that was signed."
      />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      <div className="grid-sidebar">
        <div>
          <Panel title="Templates">
            {latest.length === 0 ? (
              <div className="empty">
                <p>No templates yet.</p>
                <form className="spaced-top" action={loadStarterContracts}>
                  {hidden}
                  <button className="button accent" type="submit">Add Onside’s hourly and salaried contracts</button>
                </form>
              </div>
            ) : (
              <table className="table">
                <thead>
                  <tr><th>Document</th><th>Type</th><th>Version</th><th></th></tr>
                </thead>
                <tbody>
                  {latest.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <Link href={`?view=${t.id}`}>{t.title}</Link>
                        <small>
                          {t.file_path ? 'PDF' : `${placeholders(t.body ?? '').filter((p) => !AUTO_FIELDS.has(p)).length} fields to fill in`}
                          {t.requires_countersign && ' · countersigned'} · saved {formatDate(t.created_at)}
                        </small>
                      </td>
                      <td><Pill tone={t.kind === 'contract' ? 'info' : 'neutral'}>{templateKindLabels[t.kind]}</Pill></td>
                      <td>
                        v{t.version} {!t.is_active && <Pill>Off</Pill>}
                      </td>
                      <td>
                        <div className="button-row">
                          <Link className="button secondary small" href={`?edit=${t.family_id}#editor`}>New version</Link>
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
          </Panel>

          {previewing && (
            <Panel title={`${previewing.title} (v${previewing.version})`} description="Preview, with placeholders unfilled.">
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
          )}

          <Panel
            title={editing ? `New version of “${editing.title}”` : 'Write a new template'}
            description="Use {{placeholders}} for details you fill in when sending, e.g. {{role}} or {{start}}. {{name}}, {{firstName}}, {{club}} and {{today}} fill in automatically."
          >
            <form id="editor" className="form panel-body" action={saveTextTemplate}>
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
        </div>

        <div>
          <Panel title="Upload a policy PDF" description="E.g. Code of Conduct or Employee Handbook. Staff read it and sign to confirm.">
            <form className="form panel-body" action={uploadPolicyPdf}>
              {hidden}
              <Field label="Title"><input name="title" maxLength={160} required /></Field>
              <Field label="Replaces (optional)">
                <select name="family_id" defaultValue="">
                  <option value="">Nothing – it’s a new policy</option>
                  {latest.filter((t) => t.file_path).map((t) => (
                    <option key={t.family_id} value={t.family_id}>{t.title} (v{t.version})</option>
                  ))}
                </select>
              </Field>
              <Field label="PDF" hint="Up to 10 MB"><input name="file" type="file" accept="application/pdf,.pdf" required /></Field>
              <button className="button accent small" type="submit">Upload policy</button>
            </form>
          </Panel>
        </div>
      </div>
    </HubShell>
  );
}
