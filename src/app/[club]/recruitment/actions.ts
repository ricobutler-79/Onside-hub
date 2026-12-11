'use server';

// Recruitment actions. As with People, the club comes from the URL, membership
// is re-checked on every call, and the database rules have the final say.

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { ADMIN_ROLES, HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { brandedEmail } from '@/lib/branded-email';
import { sendEmail } from '@/lib/email';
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

/** The quick due-date choices, counted from today's date in the UK. */
function quickDue(pick: 'today' | 'tomorrow' | 'week' | 'fortnight'): string {
  const days = { today: 0, tomorrow: 1, week: 7, fortnight: 14 }[pick];
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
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
      due_quick: z.enum(['today', 'tomorrow', 'week', 'fortnight']).optional(),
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
      // A decision only counts once the step is done, as with the one-tap buttons.
      result: input.status === 'done' ? input.result : 'pending',
      due_on: input.due_quick ? quickDue(input.due_quick) : (input.due_on ?? null),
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
  // No redirect on success: the page refreshes where it is, so the list doesn't jump back to the top.
  revalidatePath(back);
}

/**
 * The interview, recorded in one go: how it was held and the decision. A pass is the decision to run vetting.
 */
export async function recordInterview(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      task_id: fields.uuid,
      format: z.enum(['in_person', 'telephone', 'video']),
      result: z.enum(['pass', 'hold', 'decline']),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Choose how the interview was held.');

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data: task } = await supabase
    .from('application_tasks')
    .select('note')
    .eq('id', input.task_id)
    .eq('application_id', input.application_id)
    .eq('org_id', club.id)
    .eq('key', 'interview_one')
    .maybeSingle();
  if (!task) backWith(back, 'error', 'Interview step not found.');

  const how = { in_person: 'In person', telephone: 'Telephone', video: 'Video call' }[input.format];
  const earlier = ((task as { note: string | null }).note ?? '').replace(/^Interview: [^·]*(?: · )?/, '').trim();
  const { error } = await supabase
    .from('application_tasks')
    .update({ status: 'done', result: input.result, note: `Interview: ${how}${earlier ? ` · ${earlier}` : ''}`.slice(0, 4000) })
    .eq('id', input.task_id)
    .eq('application_id', input.application_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
}

/**
 * HR ticks off identity or right to work on its own, without waiting for the DBS. A deliberate HR decision:
 * the database (app.guard_check) only lets an HR manager or owner verify, and records who did and when.
 * DBS is not offered here because it needs the certificate number and date (recorded on the person's Checks tab).
 */
export async function verifyStartCheck(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(
    z.object({ club: fields.slug, application_id: fields.uuid, type: z.enum(['identity', 'right_to_work']) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data: application } = await supabase
    .from('applications')
    .select('person_id')
    .eq('id', input.application_id)
    .eq('org_id', club.id)
    .maybeSingle();
  if (!application) backWith(back, 'error', 'Application not found.');

  // The day HR checked it (UK date).
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const { error } = await supabase
    .from('checks')
    .update({ status: 'verified', checked_on: today, method: 'Evidence seen and verified by HR' })
    .eq('person_id', (application as { person_id: string }).person_id)
    .eq('org_id', club.id)
    .eq('type', input.type)
    .neq('status', 'verified');
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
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
    .select('referee_name, referee_email, applications ( people ( first_name, last_name, job_title ), vacancies ( title ) )')
    .eq('id', input.reference_id)
    .eq('org_id', club.id)
    .maybeSingle();
  if (!referee) backWith(back, 'error', 'Reference not found.');
  const about = (referee as unknown as {
    applications: { people: { first_name: string; last_name: string; job_title: string | null } | null; vacancies: { title: string } | null } | null;
  }).applications;
  const candidate = about?.people ? `${about.people.first_name} ${about.people.last_name}` : 'an applicant';
  const roleTitle = about?.vacancies?.title ?? about?.people?.job_title ?? null;

  // The database creates the secret and keeps only its hash; we see it once.
  const { data: token, error } = await supabase.rpc('issue_reference_link', {
    p_reference: input.reference_id,
  });
  if (error || typeof token !== 'string') backWith(back, 'error', friendlyError(error));
  const link = `${env.siteUrl}/reference/${token}`;

  const sent = await sendEmail({
    to: referee.referee_email as string,
    subject: `Reference request for ${candidate}`,
    html: brandedEmail({
      heading: `A reference for ${candidate}`,
      paragraphs: [
        `Dear ${referee.referee_name as string}, ${candidate} has applied to ${club.name}${roleTitle ? ` as ${roleTitle}` : ''} and gave your name as a referee. They have agreed to us contacting you.`,
        'The role involves working with children, so we ask every referee a few questions about their work, their skills and their suitability. It takes about five minutes and works on a phone.',
      ],
      button: { label: 'Complete the reference', url: link },
      footnote: `This private link works once and expires in 21 days. Your answers go only to the people handling this application. If you weren’t expecting this, or can’t give a reference, just reply to this email.`,
    }),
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
      review_notes: z.string().max(4000).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase
    .from('referee_requests')
    .update({ status: input.status, review_notes: input.review_notes ?? null })
    .eq('id', input.reference_id)
    .eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.status === 'verified' ? 'Reference verified.' : 'Concern recorded.');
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
