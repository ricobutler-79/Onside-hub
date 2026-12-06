'use server';

// Recruitment actions. As with People, the club comes from the URL, membership
// is re-checked on every call, and the database rules have the final say.

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { ADMIN_ROLES, HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { escapeHtml, sendEmail } from '@/lib/email';
import { env } from '@/lib/env';

// ---------------------------------------------------------------- vacancies --

export async function createVacancy(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/recruitment`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      title: z.string().min(1).max(120),
      work_area: z.enum(['school_coaching', 'wraparound', 'non_teaching']),
      setting: z.string().max(80).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase.from('vacancies').insert({
    org_id: club.id,
    title: input.title,
    work_area: input.work_area,
    setting: input.setting ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Vacancy added.');
}

export async function setVacancyOpen(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/recruitment`);
  const input = parseForm(
    z.object({ club: fields.slug, vacancy_id: fields.uuid, is_open: z.enum(['true', 'false']) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase
    .from('vacancies')
    .update({ is_open: input.is_open === 'true' })
    .eq('id', input.vacancy_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.is_open === 'true' ? 'Vacancy reopened.' : 'Vacancy closed.');
}

// ------------------------------------------------------------- applications --

export async function updateApplication(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      stage: z.enum([
        'enquiry', 'shortlisting', 'references', 'interview_one', 'pre_practical', 'practical',
        'conditional_offer', 'vetting', 'contract', 'starter_meeting', 'admin_setup', 'probation',
      ]),
      outcome: z.enum(['active', 'on_hold', 'hired', 'rejected', 'withdrawn']),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase
    .from('applications')
    .update({ stage: input.stage, outcome: input.outcome })
    .eq('id', input.application_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Application updated.');
}

export async function updateTask(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      task_id: fields.uuid,
      status: z.enum(['todo', 'in_progress', 'done', 'not_applicable']),
      result: z.enum(['pending', 'pass', 'hold', 'decline']).default('pending'),
      due_on: fields.date.optional(),
      note: fields.longText.optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase
    .from('application_tasks')
    .update({
      status: input.status,
      result: input.result,
      due_on: input.due_on ?? null,
      note: input.note ?? null,
    })
    .eq('id', input.task_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Task updated.');
}

/** One-tap update from the step list: status (and, for decisions, the result) only. Keeps any note or due date. */
export async function quickTask(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      task_id: fields.uuid,
      status: z.enum(['todo', 'done']),
      result: z.enum(['pending', 'pass', 'hold', 'decline']).default('pending'),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase
    .from('application_tasks')
    .update({ status: input.status, result: input.status === 'todo' ? 'pending' : input.result })
    .eq('id', input.task_id)
    .eq('application_id', input.application_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.status === 'done' ? 'Step done.' : 'Step reopened.');
}

/**
 * HR only: marks every open step in one stage as done (decisions as passed). The database records who and when.
 * For people whose recruitment was completed before the hub, e.g. imported staff.
 */
export async function completeStage(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      stage: z.enum([
        'enquiry', 'shortlisting', 'references', 'interview_one', 'pre_practical', 'practical',
        'conditional_offer', 'vetting', 'contract', 'starter_meeting', 'admin_setup', 'probation',
      ]),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const open = { application_id: input.application_id, org_id: club.id, stage: input.stage };
  const [plain, decisions] = await Promise.all([
    supabase.from('application_tasks').update({ status: 'done' }).match({ ...open, decision: false })
      .in('status', ['todo', 'in_progress']),
    supabase.from('application_tasks').update({ status: 'done', result: 'pass' }).match({ ...open, decision: true })
      .in('status', ['todo', 'in_progress']),
  ]);
  const error = plain.error ?? decisions.error;
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Stage marked done.');
}

export async function approveStart(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase } = await requireMember(input.club, HR_ROLES);
  // All the checking happens inside the database function.
  const { error } = await supabase.rpc('approve_start', { p_application: input.application_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Cleared to start.');
}

// --------------------------------------------------------------- references --

export async function addReferee(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      referee_name: z.string().min(1).max(120),
      referee_email: fields.email,
      referee_org: z.string().max(120).optional(),
      relationship: z.string().max(120).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { club: _club, ...referee } = input;
  const { error } = await supabase.from('referee_requests').insert({ ...referee, org_id: club.id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Referee added. Send them the request when you’re ready.');
}

export async function sendReferenceRequest(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({ club: fields.slug, application_id: fields.uuid, reference_id: fields.uuid }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data: referee } = await supabase
    .from('referee_requests')
    .select('referee_name, referee_email')
    .eq('id', input.reference_id)
    .eq('org_id', club.id)
    .maybeSingle();
  if (!referee) backWith(back, 'error', 'Reference not found.');

  // The database creates the secret and keeps only its hash; we see it once.
  const { data: token, error } = await supabase.rpc('issue_reference_link', {
    p_reference: input.reference_id,
  });
  if (error || typeof token !== 'string') backWith(back, 'error', friendlyError(error));
  const link = `${env.siteUrl}/reference/${token}`;

  const sent = await sendEmail({
    to: referee.referee_email as string,
    subject: `Reference request from ${club.name}`,
    html: `<p>Dear ${escapeHtml(referee.referee_name as string)},</p>
<p>${escapeHtml(club.name)} has asked for a reference. Please complete it using this private link, which works once and expires in 21 days:</p>
<p><a href="${link}">${link}</a></p>
<p>Thank you.</p>`,
  });

  if (!sent) {
    // No email service configured: show the link once so staff can send it themselves.
    (await cookies()).set(`reference-link-${input.reference_id}`, link, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: back,
      maxAge: 300,
    });
  }
  revalidatePath(back);
  backWith(back, 'notice', sent ? 'Reference request emailed.' : 'Link created. Copy it from below and send it to the referee.');
}

export async function reviewReference(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      reference_id: fields.uuid,
      status: z.enum(['verified', 'concern']),
      review_notes: z.string().min(5, 'add a short note about how you checked it').max(4000),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase
    .from('referee_requests')
    .update({ status: input.status, review_notes: input.review_notes })
    .eq('id', input.reference_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Reference reviewed.');
}

export async function removeReferee(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({ club: fields.slug, application_id: fields.uuid, reference_id: fields.uuid }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { error, count } = await supabase
    .from('referee_requests')
    .delete({ count: 'exact' })
    .eq('id', input.reference_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  if (!count) backWith(back, 'error', 'Only references that haven’t been sent can be removed.');
  revalidatePath(back);
  backWith(back, 'notice', 'Referee removed.');
}

// ------------------------------------------------------------- safeguarding --

export async function saveDeclaration(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      has_disclosure: z.enum(['yes', 'no']),
      details: z.string().max(8000).optional(),
      declared_on: fields.date,
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase.from('safeguarding_declarations').upsert(
    {
      org_id: club.id,
      application_id: input.application_id,
      has_disclosure: input.has_disclosure === 'yes',
      details: input.details ?? null,
      declared_on: input.declared_on,
    },
    { onConflict: 'application_id' },
  );
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Safeguarding declaration saved.');
}
