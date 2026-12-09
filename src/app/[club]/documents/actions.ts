'use server';

// Contract and policy templates (HR managers and owners). Templates are never
// edited: saving changes creates a new version and retires the old one.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { MAX_UPLOAD_BYTES, detectMimeType, sha256Hex } from '@/lib/files';
import { missingStarterDocuments } from '@/lib/starter-documents';

const libraryPath = (form: FormData) => pathFrom(form, (club) => `/${club}/documents`);

export async function saveTextTemplate(form: FormData) {
  const back = libraryPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      kind: z.enum(['contract', 'policy']),
      title: z.string().min(1).max(160),
      body: z.string().min(20, 'add the document text').max(400_000),
      requires_countersign: z.enum(['yes', 'no']).optional(),
      family_id: fields.uuid.optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase.from('document_templates').insert({
    org_id: club.id,
    kind: input.kind,
    title: input.title,
    body: input.body.replace(/\r\n/g, '\n'),
    requires_countersign: input.kind === 'contract' || input.requires_countersign === 'yes',
    ...(input.family_id ? { family_id: input.family_id } : {}),
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.family_id ? 'New version saved. It will be used from now on.' : 'Template saved.');
}

export async function uploadPolicyPdf(form: FormData) {
  const back = libraryPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      title: z.string().min(1).max(160),
      file: z.instanceof(File),
      family_id: fields.uuid.optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Give the policy a title and choose a PDF.');

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  if (input.file.size === 0 || input.file.size > MAX_UPLOAD_BYTES) backWith(back, 'error', 'PDFs must be under 10 MB.');
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  if (detectMimeType(bytes) !== 'application/pdf') backWith(back, 'error', 'Policies must be PDF files.');

  const path = `${club.id}/templates/${crypto.randomUUID()}.pdf`;
  const storage = supabase.storage.from('club-documents');
  const upload = await storage.upload(path, bytes, { contentType: 'application/pdf', upsert: false });
  if (upload.error) backWith(back, 'error', 'The upload failed. Please try again.');

  const { error } = await supabase.from('document_templates').insert({
    org_id: club.id,
    kind: 'policy',
    title: input.title,
    file_path: path,
    file_sha256: await sha256Hex(bytes),
    requires_countersign: false,
    ...(input.family_id ? { family_id: input.family_id } : {}),
  });
  if (error) {
    await storage.remove([path]);
    backWith(back, 'error', friendlyError(error));
  }
  revalidatePath(back);
  backWith(back, 'notice', input.family_id ? 'New version uploaded.' : 'Policy uploaded.');
}

export async function setTemplateActive(form: FormData) {
  const back = libraryPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, template_id: fields.uuid, active: z.enum(['true', 'false']) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase
    .from('document_templates')
    .update({ is_active: input.active === 'true' })
    .eq('id', input.template_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.active === 'true' ? 'Template switched back on.' : 'Template switched off.');
}

export async function loadStarterDocuments(form: FormData) {
  const back = libraryPath(form);
  const input = parseForm(z.object({ club: fields.slug }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data: existing } = await supabase.from('document_templates').select('title').eq('org_id', club.id);
  const toAdd = missingStarterDocuments((existing ?? []).map((t) => t.title as string));
  if (toAdd.length === 0) backWith(back, 'notice', 'Everything is already added.');

  const { error } = await supabase.from('document_templates').insert(
    toAdd.map((t) => ({
      org_id: club.id,
      kind: t.kind,
      title: t.title,
      body: t.body,
      requires_countersign: t.requiresCountersign,
    })),
  );
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', `${toAdd.length === 1 ? '1 document' : `${toAdd.length} documents`} added: ${toAdd.map((t) => t.title).join(', ')}. Read them through before sending.`);
}
