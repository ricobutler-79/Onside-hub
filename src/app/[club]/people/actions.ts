'use server';

// Every action re-checks membership from the URL's club and never trusts an
// org id sent by the browser. The database's row level security and rules
// (supabase/migrations) are the final word on what is allowed.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { ADMIN_ROLES, HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { TRAINING_ITEMS, categoryExpires } from '@/lib/compliance';
import { MAX_UPLOAD_BYTES, cleanFileName, detectMimeType, sha256Hex } from '@/lib/files';
import { MAX_PHOTO_BYTES, PHOTO_BUCKET, PHOTO_TYPES } from '@/lib/photos';
import { inviteToApply } from '@/lib/invite-applicant';

/** Back to the person's record, on the tab the form was sent from. */
const personPath = (form: FormData) => {
  const path = pathFrom(form, (club, id) => `/${club}/people/${id('person_id')}`);
  const tab = String(form.get('tab') ?? '');
  return path !== '/' && /^(checks|training|documents|recruitment)$/.test(tab) ? `${path}?tab=${tab}` : path;
};

const workArea = z.enum(['school_coaching', 'wraparound', 'non_teaching']);

const personSchema = z.object({
  club: fields.slug,
  first_name: fields.name,
  last_name: fields.name,
  job_title: z.string().max(120).optional(),
  email: fields.email.optional(),
  phone: z.string().max(30).optional(),
  work_area: workArea.optional(),
  setting: z.string().max(80).optional(),
  start_date: fields.date.optional(),
});

export async function createPerson(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/people/new`);
  const input = parseForm(personSchema.extend({ invite: z.literal('on').optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  if (input.invite && !input.email) backWith(back, 'error', 'Add their email address so we can send the application form, or untick the invitation.');

  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const { club: _slug, invite, ...person } = input;
  const { data, error } = await supabase
    .from('people')
    .insert({ ...person, org_id: org.id })
    .select('id')
    .single();
  if (error) backWith(`/${org.slug}/people/new`, 'error', friendlyError(error));

  if (!invite) redirect(`/${org.slug}/people/${data.id}?notice=${encodeURIComponent('Person added.')}`);
  await startAndInvite(supabase, org, data.id as string);
}

/**
 * One step from a person to an emailed application form: starts their recruitment if it
 * hasn't been started, sends the form, and lands on the application.
 */
async function startAndInvite(
  supabase: Awaited<ReturnType<typeof requireMember>>['supabase'],
  org: { id: string; name: string; slug: string },
  personId: string,
): Promise<never> {
  const personPage = `/${org.slug}/people/${personId}`;
  const { data: existing } = await supabase
    .from('applications')
    .select('id')
    .eq('org_id', org.id)
    .eq('person_id', personId)
    .eq('outcome', 'active')
    .order('created_at', { ascending: false })
    .limit(1);
  let applicationId = (existing?.[0]?.id as string | undefined) ?? null;
  if (!applicationId) {
    const { data: created, error } = await supabase
      .from('applications')
      .insert({ org_id: org.id, person_id: personId })
      .select('id')
      .single();
    if (error) backWith(personPage, 'error', `Person added, but recruitment couldn’t be started: ${friendlyError(error)}`);
    applicationId = created.id as string;
  }
  const outcome = await inviteToApply(supabase, org, applicationId);
  backWith(`/${org.slug}/recruitment/${applicationId}`, outcome.ok ? 'notice' : 'error', outcome.message);
}

/** "Invite to apply" on a person's record: the same one step for someone already added. */
export async function invitePerson(form: FormData) {
  const back = personPath(form);
  const input = parseForm(z.object({ club: fields.slug, person_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const { data: person } = await supabase.from('people').select('id').eq('org_id', org.id).eq('id', input.person_id).maybeSingle();
  if (!person) backWith(back, 'error', 'Person not found.');
  await startAndInvite(supabase, org, input.person_id);
}

export async function updatePerson(form: FormData) {
  const schema = personSchema.extend({
    person_id: fields.uuid,
    status: z.enum(['applicant', 'active', 'left']),
  });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const { club: _slug, person_id, ...changes } = input;
  const { error } = await supabase
    .from('people')
    .update({
      ...changes,
      // Clearing a field in the form should clear it in the database.
      job_title: changes.job_title ?? null,
      email: changes.email ?? null,
      phone: changes.phone ?? null,
      work_area: changes.work_area ?? null,
      setting: changes.setting ?? null,
      start_date: changes.start_date ?? null,
    })
    .eq('id', person_id)
    .eq('org_id', org.id);
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Details saved.');
}

export async function updateCheck(form: FormData) {
  const schema = z.object({
    club: fields.slug,
    person_id: fields.uuid,
    check_id: fields.uuid,
    status: z.enum(['pending', 'requested', 'verified', 'needs_action', 'not_required']),
    checked_on: fields.date.optional(),
    method: fields.shortText.optional(),
    reference: z.string().max(120).optional(),
    review_on: fields.date.optional(),
    notes: z.string().max(2000).optional(),
  });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase
    .from('checks')
    .update({
      status: input.status,
      checked_on: input.checked_on ?? null,
      method: input.method ?? null,
      reference: input.reference ?? null,
      review_on: input.review_on ?? null,
      notes: input.notes ?? null,
    })
    .eq('id', input.check_id)
    .eq('org_id', org.id);
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Check updated.');
}

export async function uploadDocument(form: FormData) {
  const schema = z.object({
    club: fields.slug,
    person_id: fields.uuid,
    kind: z.enum(['cv', 'identity', 'right_to_work', 'dbs', 'qualification', 'reference', 'contract', 'training', 'screening_report', 'other']),
    file: z.instanceof(File),
  });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', 'Choose a file and what kind of document it is.');

  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const { file } = input;
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) backWith(back, 'error', 'Files must be under 10 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectMimeType(bytes);
  if (!mimeType) backWith(back, 'error', 'Upload a PDF, JPEG, PNG or HEIC file.');

  // Random path: never built from the file name, so names can't be used to escape the folder.
  const path = `${org.id}/${input.person_id}/${crypto.randomUUID()}`;
  const storage = supabase.storage.from('people-documents');

  const upload = await storage.upload(path, bytes, { contentType: mimeType, upsert: false });
  if (upload.error) backWith(back, 'error', 'The upload failed. Please try again.');

  const { error } = await supabase.from('documents').insert({
    org_id: org.id,
    person_id: input.person_id,
    kind: input.kind,
    storage_path: path,
    file_name: cleanFileName(file.name),
    mime_type: mimeType,
    size_bytes: file.size,
    sha256: await sha256Hex(bytes),
  });
  if (error) {
    await storage.remove([path]); // don't leave an orphaned file behind
    backWith(back, 'error', friendlyError(error));
  }

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Document uploaded.');
}

export async function deleteDocument(form: FormData) {
  const schema = z.object({ club: fields.slug, person_id: fields.uuid, document_id: fields.uuid });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, HR_ROLES);
  const { data, error } = await supabase
    .from('documents')
    .delete()
    .eq('id', input.document_id)
    .eq('org_id', org.id)
    .select('storage_path')
    .single();
  if (error) backWith(back, 'error', friendlyError(error));
  await supabase.storage.from('people-documents').remove([data.storage_path as string]);

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Document deleted.');
}

export async function startApplication(form: FormData) {
  const schema = z.object({ club: fields.slug, person_id: fields.uuid, vacancy_id: fields.uuid.optional() });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const { data, error } = await supabase
    .from('applications')
    .insert({ org_id: org.id, person_id: input.person_id, vacancy_id: input.vacancy_id ?? null })
    .select('id')
    .single();
  if (error) backWith(back, 'error', friendlyError(error));

  redirect(`/${org.slug}/recruitment/${data.id}`);
}

// --------------------------------------------------------- personal details --

const optionalText = (max: number) => z.string().max(max).optional();

/** HR managers and owners only; the database refuses anyone else. */
export async function savePersonDetails(form: FormData) {
  const schema = z.object({
    club: fields.slug,
    person_id: fields.uuid,
    date_of_birth: fields.date.optional(),
    home_address: optionalText(300),
    emergency_contact: optionalText(200),
    contract_type: optionalText(80),
    working_pattern: optionalText(80),
  });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase.from('person_details').upsert({
    person_id: input.person_id,
    org_id: org.id,
    date_of_birth: input.date_of_birth ?? null,
    home_address: input.home_address ?? null,
    emergency_contact: input.emergency_contact ?? null,
    contract_type: input.contract_type ?? null,
    working_pattern: input.working_pattern ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Personal details saved.');
}

// ----------------------------------------------------------- qualifications --

const qualificationSchema = z.object({
  club: fields.slug,
  person_id: fields.uuid,
  qualification_id: fields.uuid.optional(),
  title: z.string().min(1).max(200),
  category: optionalText(60),
  level: optionalText(60),
  provider: optionalText(120),
  completed_on: fields.date.optional(),
  expires_on: fields.date.optional(),
  reference: optionalText(120),
});

/** Adds a qualification, or saves changes to one. Only categories that expire keep an expiry date. */
export async function saveQualification(form: FormData) {
  const back = personPath(form);
  const input = parseForm(qualificationSchema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const expires = categoryExpires(input.category);
  const values = {
    title: input.title,
    category: input.category ?? null,
    level: input.level ?? null,
    provider: input.provider ?? null,
    completed_on: input.completed_on ?? null,
    expires_on: expires ? (input.expires_on ?? null) : null,
    no_expiry: !expires,
    reference: input.reference ?? null,
  };
  const { error } = input.qualification_id
    ? await supabase.from('qualifications').update(values)
        .eq('id', input.qualification_id).eq('person_id', input.person_id).eq('org_id', org.id)
    : await supabase.from('qualifications').insert({ ...values, org_id: org.id, person_id: input.person_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', input.qualification_id ? 'Qualification saved.' : 'Qualification added.');
}

export async function deleteQualification(form: FormData) {
  const schema = z.object({ club: fields.slug, person_id: fields.uuid, qualification_id: fields.uuid });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase.from('qualifications').delete()
    .eq('id', input.qualification_id).eq('person_id', input.person_id).eq('org_id', org.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Qualification removed.');
}

// ------------------------------------------------------- passport: not required --

/** HR only: a training item isn't needed for this person (with a reason), or is needed again. */
export async function setPassportExemption(form: FormData) {
  const schema = z.object({
    club: fields.slug,
    person_id: fields.uuid,
    item: z.enum(TRAINING_ITEMS),
    required: z.literal('yes').optional(),
    reason: z.string().max(300).optional(),
  });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, HR_ROLES);
  if (input.required === 'yes') {
    const { error } = await supabase.from('passport_exemptions').delete()
      .eq('person_id', input.person_id).eq('item', input.item).eq('org_id', org.id);
    if (error) backWith(back, 'error', friendlyError(error));
    revalidatePath(back.replace(/\?.*$/, ''));
    backWith(back, 'notice', 'Marked as required again.');
  }
  if ((input.reason ?? '').length < 5) backWith(back, 'error', 'Say briefly why this isn’t required for this person.');
  const { error } = await supabase.from('passport_exemptions')
    .insert({ org_id: org.id, person_id: input.person_id, item: input.item, reason: input.reason });
  if (error) backWith(back, 'error', error.code === '23505' ? 'That’s already marked as not required.' : friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Marked as not required.');
}

/** OnsideID photo: HR only (the database and storage rules check again). Replaces any earlier photo. */
export async function uploadStaffPhoto(form: FormData) {
  const schema = z.object({ club: fields.slug, person_id: fields.uuid, file: z.instanceof(File) });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', 'Choose a photo to upload.');

  const { supabase, club: org } = await requireMember(input.club, HR_ROLES);
  const { file } = input;
  if (file.size === 0 || file.size > MAX_PHOTO_BYTES) backWith(back, 'error', 'Photos must be under 5 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectMimeType(bytes);
  if (!mimeType || !PHOTO_TYPES.includes(mimeType)) backWith(back, 'error', 'Upload a JPEG or PNG photo.');

  const { data: current } = await supabase
    .from('people').select('photo_path').eq('org_id', org.id).eq('id', input.person_id).maybeSingle();
  if (!current) backWith(back, 'error', 'Person not found.');

  const path = `${org.id}/${input.person_id}/${crypto.randomUUID()}`;
  const storage = supabase.storage.from(PHOTO_BUCKET);
  const upload = await storage.upload(path, bytes, { contentType: mimeType, upsert: false });
  if (upload.error) backWith(back, 'error', 'The upload failed. Please try again.');

  const { error } = await supabase.from('people').update({ photo_path: path })
    .eq('org_id', org.id).eq('id', input.person_id);
  if (error) {
    await storage.remove([path]);
    backWith(back, 'error', friendlyError(error));
  }
  const old = (current as { photo_path: string | null }).photo_path;
  if (old) await storage.remove([old]);

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Photo saved.');
}

export async function removeStaffPhoto(form: FormData) {
  const schema = z.object({ club: fields.slug, person_id: fields.uuid });
  const back = personPath(form);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club: org } = await requireMember(input.club, HR_ROLES);
  const { data: current } = await supabase
    .from('people').select('photo_path').eq('org_id', org.id).eq('id', input.person_id).maybeSingle();
  const old = (current as { photo_path: string | null } | null)?.photo_path;
  if (!old) backWith(back, 'notice', 'There was no photo to remove.');

  const { error } = await supabase.from('people').update({ photo_path: null })
    .eq('org_id', org.id).eq('id', input.person_id);
  if (error) backWith(back, 'error', friendlyError(error));
  await supabase.storage.from(PHOTO_BUCKET).remove([old]);

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Photo removed.');
}
