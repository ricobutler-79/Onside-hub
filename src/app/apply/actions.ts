'use server';

// Applicant portal actions. The applicant's own session is used for all data,
// so row level security limits every change to their own application.

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireApplicant } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm } from '@/lib/actions';
import { parseApplicationForm, refereeKindLabels, submitProblems, type RefereeKind } from '@/lib/application-form';
import { sendApplicantLink } from '@/lib/applicant-login';
import { APPLICANT_FILE_KINDS } from '@/lib/applicant-files';
import { cleanFileName, detectMimeType, MAX_UPLOAD_BYTES, sha256Hex } from '@/lib/files';
import { createClient } from '@/lib/supabase/server';
import { MAX_STRENGTHS, cleanSelfAssessment } from '@/lib/staff-observation';

export async function requestApplicantLink(form: FormData) {
  const input = parseForm(z.object({ email: fields.email }), form);
  if (typeof input === 'string') backWith('/apply/sign-in', 'error', 'Enter a valid email address.');
  try {
    await sendApplicantLink(input.email.toLowerCase());
  } catch {
    // Fall through to the same message, so the page never reveals who has applied.
  }
  backWith('/apply/sign-in', 'notice', 'If that email has an application with us, a sign-in link is on its way.');
}

export async function signOutApplicant() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/apply/sign-in');
}

export async function saveApplication(form: FormData) {
  const formId = z.uuid().safeParse(form.get('form_id'));
  if (!formId.success) redirect('/apply');
  const back = `/apply/${formId.data}`;
  const submit = form.get('intent') === 'submit';

  const { supabase } = await requireApplicant();
  const answers = parseApplicationForm(form);
  const problems = submit ? submitProblems(answers) : [];

  const { data, error } = await supabase
    .from('application_forms')
    .update({ data: answers, ...(submit && problems.length === 0 ? { status: 'submitted' } : {}) })
    .eq('id', formId.data)
    .select('id, application_id');
  if (error) backWith(back, 'error', friendlyError(error));
  if (!data?.length) backWith(back, 'error', 'This application can’t be changed now.');

  // Sent: their referees go straight onto the application, ready for HR to contact (only if none are there yet).
  if (submit && problems.length === 0) {
    const applicationId = (data[0] as { application_id: string }).application_id;
    const { data: existing } = await supabase.rpc('my_referees');
    const already = ((existing ?? []) as { application_id: string }[]).some((r) => r.application_id === applicationId);
    if (!already) {
      for (const r of (answers.referees ?? []).filter((x) => x.name && x.email)) {
        await supabase.rpc('save_my_referee', {
          p_application: applicationId,
          p_referee: null,
          p_name: r.name,
          p_email: r.email,
          p_org: r.organisation ?? '',
          p_relationship: [r.kind && r.kind in refereeKindLabels ? refereeKindLabels[r.kind as RefereeKind] : null, r.relationship]
            .filter(Boolean).join(' · ').slice(0, 120),
        });
      }
    }
  }

  revalidatePath(back);
  if (problems.length) {
    backWith(back, 'error', `Saved, but not sent yet. Still needed: ${problems.join('; ')}.`);
  }
  backWith(back, 'notice', submit ? 'Thank you — your application has been sent.' : 'Your answers are saved.');
}

// ------------------------------------------------------------- e-signatures --

export async function signDocument(form: FormData) {
  const id = z.uuid().safeParse(form.get('request_id'));
  if (!id.success) redirect('/apply');
  const back = `/apply/sign/${id.data}`;
  const input = parseForm(
    z.object({ request_id: fields.uuid, full_name: z.string().min(2).max(160), intent: z.literal('on') }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Type your full name and tick the statement to sign.');

  const { supabase } = await requireApplicant();
  // Recorded as evidence of how the signature was made (as reported by the browser and network).
  const requestHeaders = await headers();
  const ip = (requestHeaders.get('x-forwarded-for') ?? requestHeaders.get('x-real-ip') ?? '').split(',')[0]?.trim() || null;
  const { error } = await supabase.rpc('sign_document', {
    p_request: input.request_id,
    p_name: input.full_name,
    p_intent_accepted: true,
    p_ip: ip,
    p_user_agent: requestHeaders.get('user-agent')?.slice(0, 300) ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Signed. Thank you — you can print or save a copy below.');
}

export async function declineDocument(form: FormData) {
  const id = z.uuid().safeParse(form.get('request_id'));
  if (!id.success) redirect('/apply');
  const back = `/apply/sign/${id.data}`;
  const reason = String(form.get('reason') ?? '').trim().slice(0, 500);
  if (reason.length < 5) backWith(back, 'error', 'Tell us briefly what needs changing.');

  const { supabase } = await requireApplicant();
  const { error } = await supabase.rpc('decline_document', { p_request: id.data, p_reason: reason });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Thanks — we’ve let the club know. They’ll be in touch.');
}

// ------------------------------------------------------------ annual leave --

export async function requestLeave(form: FormData) {
  const input = parseForm(
    z.object({
      staff_year_id: fields.uuid,
      starts_on: fields.date,
      ends_on: fields.date,
      reason: z.string().max(500).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith('/apply/leave', 'error', 'Choose your first and last day.');

  const { supabase } = await requireApplicant();
  const { data: year } = await supabase
    .from('staff_leave_years')
    .select('org_id')
    .eq('id', input.staff_year_id)
    .maybeSingle();
  if (!year) backWith('/apply/leave', 'error', 'Your leave allowance isn’t set up yet. Ask HR.');

  const { data, error } = await supabase
    .from('leave_requests')
    .insert({
      org_id: year.org_id,
      staff_year_id: input.staff_year_id,
      starts_on: input.starts_on,
      ends_on: input.ends_on,
      reason: input.reason ?? null,
    })
    .select('days, outside_school_holidays')
    .single();
  if (error) backWith('/apply/leave', 'error', friendlyError(error));
  revalidatePath('/apply/leave');
  backWith('/apply/leave', 'notice', data.outside_school_holidays
    ? `Requested (${data.days} days). Some days are outside school holidays, so this needs exceptional approval.`
    : `Requested (${data.days} days). You’ll see the decision here.`);
}

export async function withdrawLeave(form: FormData) {
  const id = z.uuid().safeParse(form.get('request_id'));
  if (!id.success) redirect('/apply/leave');
  const { supabase } = await requireApplicant();
  const { data, error } = await supabase.rpc('withdraw_leave', { p_request: id.data });
  if (error) backWith('/apply/leave', 'error', friendlyError(error));
  revalidatePath('/apply/leave');
  backWith('/apply/leave', 'notice', data === 'withdrawn' ? 'Request withdrawn.' : 'Cancellation requested. HR will confirm.');
}

/**
 * An applicant sends one of their own files (CV, photo ID, right to work, a qualification).
 * The database decides it is theirs and marks it "waiting" for HR; they can't open, change or
 * remove it afterwards. The type is read from the file's bytes, never from its name.
 */
export async function uploadApplicantFile(form: FormData) {
  const back = '/apply';
  const input = parseForm(z.object({
    form_id: fields.uuid.optional(),
    application_id: fields.uuid.optional(),
    kind: z.enum(APPLICANT_FILE_KINDS),
    file: z.instanceof(File),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', 'Choose a file to send.');

  const { supabase } = await requireApplicant();
  // Their own application form (or, for candidates moved from the old hub, their own application) tells us
  // which club and person record this is for. Row level security only returns their own.
  const { data: own } = input.form_id
    ? await supabase.from('application_forms').select('org_id, person_id').eq('id', input.form_id).maybeSingle()
    : input.application_id
      ? await supabase.from('applications').select('org_id, person_id').eq('id', input.application_id).maybeSingle()
      : { data: null };
  const person = own ? { id: own.person_id as string, org_id: own.org_id as string } : null;
  if (!person) backWith(back, 'error', 'We couldn’t find your application. Sign in again and retry.');

  const { file } = input;
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) backWith(back, 'error', 'Files must be under 10 MB. Try a photo instead of a scan.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectMimeType(bytes);
  if (!mimeType) backWith(back, 'error', 'Send a PDF or a photo (JPEG, PNG or HEIC).');

  // Random path inside the applicant's own folder; never built from the file name.
  const path = `${person.org_id}/${person.id}/${crypto.randomUUID()}`;
  const upload = await supabase.storage.from('people-documents').upload(path, bytes, { contentType: mimeType, upsert: false });
  if (upload.error) backWith(back, 'error', 'The upload didn’t go through. Please try again.');

  const { error } = await supabase.from('documents').insert({
    org_id: person.org_id,
    person_id: person.id,
    kind: input.kind,
    storage_path: path,
    file_name: cleanFileName(file.name),
    mime_type: mimeType,
    size_bytes: file.size,
    sha256: await sha256Hex(bytes),
  });
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath('/apply');
  backWith(back, 'notice', 'Thank you, we’ve got it. We’ll let you know here if we need anything else.');
}

// ------------------------------------------------------------ your details --

const detailsSchema = z.object({
  person_id: fields.uuid,
  phone: z.string().min(5, 'add your phone number').max(30),
  date_of_birth: fields.date,
  home_address: z.string().min(5, 'add your address').max(300),
  emergency_contact: z.string().min(5, 'add an emergency contact').max(200),
  correct: z.literal('on', 'tick the box to confirm your details are correct'),
});

/** Staff: save any corrections to their own details and confirm them. The database checks it is their own record. */
export async function confirmMyDetails(form: FormData) {
  const back = '/apply/details';
  const input = parseForm(detailsSchema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase } = await requireApplicant();
  const { error } = await supabase.rpc('confirm_my_details', {
    p_person: input.person_id,
    p_phone: input.phone,
    p_date_of_birth: input.date_of_birth,
    p_home_address: input.home_address,
    p_emergency_contact: input.emergency_contact,
  });
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back);
  revalidatePath('/apply');
  backWith(back, 'notice', 'Thank you. Your details are confirmed.');
}

// ------------------------------------------------------------ referees --

const refereeSchema = z.object({
  application_id: fields.uuid,
  referee_id: fields.uuid.optional(),
  name: z.string().trim().min(2, 'add their name').max(120),
  email: z.email('add a valid email address').max(254),
  org: z.string().trim().max(120).optional(),
  relationship: z.string().trim().min(2, 'say how they know you').max(120),
});

/** Candidates: add or correct one of their own referees. The database checks it is their own application. */
export async function saveMyReferee(form: FormData) {
  const back = '/apply';
  const input = parseForm(refereeSchema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase } = await requireApplicant();
  const { error } = await supabase.rpc('save_my_referee', {
    p_application: input.application_id,
    p_referee: input.referee_id ?? null,
    p_name: input.name,
    p_email: input.email,
    p_org: input.org ?? '',
    p_relationship: input.relationship,
  });
  if (error) backWith(back, 'error', error.code === '22023' ? error.message : friendlyError(error));
  revalidatePath('/apply');
  backWith(back, 'notice', input.referee_id ? 'Referee updated.' : 'Referee saved. Thank you.');
}

export async function removeMyReferee(form: FormData) {
  const back = '/apply';
  const input = parseForm(z.object({ referee_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase } = await requireApplicant();
  const { error } = await supabase.rpc('remove_my_referee', { p_referee: input.referee_id });
  if (error) backWith(back, 'error', error.code === '22023' ? error.message : friendlyError(error));
  revalidatePath('/apply');
  backWith(back, 'notice', 'Referee removed.');
}

// -------------------------------------------------------- observations --

/** Staff: their self-assessment before an observation. The database checks it is their own and still open. */
export async function saveMySelfAssessment(form: FormData) {
  const id = String(form.get('observation_id') ?? '');
  const back = /^[0-9a-f-]{36}$/i.test(id) ? `/apply/observations/${id}` : '/apply/observations';
  const input = parseForm(z.object({
    observation_id: fields.uuid,
    context: z.enum(['schools', 'wraparound']),
    improve: z.string().max(30).optional(),
    note: z.string().max(1000).optional(),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const picked = form.getAll('strengths').filter((value): value is string => typeof value === 'string');
  const choices = cleanSelfAssessment(input.context, picked, input.improve);
  if (choices.tooMany) backWith(back, 'error', `Please choose up to ${MAX_STRENGTHS} strengths.`);

  const { supabase } = await requireApplicant();
  const { error } = await supabase.rpc('save_my_self_assessment', {
    p_observation: input.observation_id,
    p_strengths: choices.strengths,
    p_improve: choices.improve,
    p_note: input.note ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back);
  revalidatePath('/apply/observations');
  revalidatePath('/apply');
  backWith(back, 'notice', 'Thank you. Your observer will see this before they visit. You can change it until then.');
}

/** Staff: their reply to an observation that has been shared with them. */
export async function saveMyObservationReply(form: FormData) {
  const id = String(form.get('observation_id') ?? '');
  const back = /^[0-9a-f-]{36}$/i.test(id) ? `/apply/observations/${id}` : '/apply/observations';
  const input = parseForm(z.object({
    observation_id: fields.uuid,
    well: z.string().max(2000).optional(),
    help: z.string().max(2000).optional(),
    read: z.literal('on').optional(),
    discussed: z.literal('on').optional(),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase } = await requireApplicant();
  const { error } = await supabase.rpc('save_my_observation_reply', {
    p_observation: input.observation_id,
    p_well: input.well ?? null,
    p_help: input.help ?? null,
    p_read: input.read === 'on',
    p_discussed: input.discussed === 'on',
  });
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back);
  revalidatePath('/apply/observations');
  revalidatePath('/apply');
  backWith(back, 'notice', 'Saved. Thank you for your reply.');
}
