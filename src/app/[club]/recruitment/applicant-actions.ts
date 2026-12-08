'use server';

// Staff actions for the applicant portal: invite, resend the sign-in link, and
// accept or send back a submitted form.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { linkApplicantLogin, sendApplicantInvite, sendApplicantLink, sendApplicantReminder } from '@/lib/applicant-login';
import { canNudge, isStuck, nextMove, type JourneyRow } from '@/lib/journey';
import { sendTrainingRequest } from '@/lib/training-request';
import type { ApplicationAnswers } from '@/lib/application-form';
import { env } from '@/lib/env';

const applicationPath = (form: FormData) =>
  pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);

type ApplicationRow = {
  id: string;
  people: { id: string; first_name: string; email: string | null };
  vacancies: { title: string } | null;
};

export async function inviteApplicant(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data } = await supabase
    .from('applications')
    .select('id, people ( id, first_name, email ), vacancies ( title )')
    .eq('id', input.application_id)
    .eq('org_id', club.id)
    .maybeSingle();
  const application = data as ApplicationRow | null;
  if (!application) backWith(back, 'error', 'Application not found.');
  const email = application.people.email?.toLowerCase();
  if (!email) backWith(back, 'error', 'Add the applicant’s email address to their record first.');

  try {
    await linkApplicantLogin(application.people.id, email);
  } catch (error) {
    backWith(back, 'error', error instanceof Error && error.message.includes('already linked')
      ? 'This person’s record is already linked to a different email sign-in.'
      : 'Couldn’t set up the applicant’s sign-in. Please try again.');
  }

  const { error } = await supabase.from('application_forms').insert({
    org_id: club.id,
    application_id: application.id,
    person_id: application.people.id,
    role_title: application.vacancies?.title ?? 'General application',
    club_name: club.name,
  });
  if (error && error.code !== '23505') backWith(back, 'error', friendlyError(error));

  let result: 'sent' | 'team-member';
  try {
    result = await sendApplicantInvite(email, {
      firstName: application.people.first_name,
      clubName: club.name,
      roleTitle: application.vacancies?.title ?? 'General application',
    });
  } catch {
    backWith(back, 'error', 'The form is ready, but the email couldn’t be sent. Try “Resend link” in a minute.');
  }

  await supabase
    .from('application_tasks')
    .update({ status: 'done' })
    .eq('application_id', application.id)
    .eq('key', 'application_pack')
    .neq('status', 'done');

  revalidatePath(back);
  backWith(back, 'notice', result === 'team-member'
    ? `${application.people.first_name} is already on the team, so no link was emailed. They can sign in as usual and open ${env.siteUrl}/apply.`
    : `Application form emailed to ${email}.`);
}

export async function resendApplicantLink(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data } = await supabase
    .from('applications')
    .select('people ( email )')
    .eq('id', input.application_id)
    .eq('org_id', club.id)
    .maybeSingle();
  const email = (data as { people: { email: string | null } } | null)?.people.email?.toLowerCase();
  if (!email) backWith(back, 'error', 'The applicant has no email address.');

  try {
    await sendApplicantLink(email);
  } catch {
    backWith(back, 'error', 'The email couldn’t be sent. Please try again in a minute.');
  }
  backWith(back, 'notice', `A new sign-in link was emailed to ${email}.`);
}

export async function reviewApplicationForm(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      form_id: fields.uuid,
      decision: z.enum(['accept', 'changes']),
      review_note: z.string().max(2000).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data: updated, error } = await supabase
    .from('application_forms')
    .update({
      status: input.decision === 'accept' ? 'accepted' : 'changes_requested',
      review_note: input.review_note ?? null,
    })
    .eq('id', input.form_id)
    .eq('org_id', club.id)
    .select('data')
    .single();
  if (error) backWith(back, 'error', friendlyError(error));

  if (input.decision === 'changes') {
    revalidatePath(back);
    backWith(back, 'notice', 'Sent back to the applicant with your note. They’ll see it when they sign in.');
  }

  // Accepted: tick "Review the completed application" and add the referees they gave.
  await supabase
    .from('application_tasks')
    .update({ status: 'done' })
    .eq('application_id', input.application_id)
    .eq('key', 'application_received');

  const { count } = await supabase
    .from('referee_requests')
    .select('id', { count: 'exact', head: true })
    .eq('application_id', input.application_id);
  const referees = ((updated.data as ApplicationAnswers).referees ?? []).filter((r) => r.name && r.email);
  if (!count && referees.length) {
    await supabase.from('referee_requests').insert(
      referees.map((r) => ({
        org_id: club.id,
        application_id: input.application_id,
        referee_name: r.name,
        referee_email: r.email,
        referee_org: r.organisation || null,
        relationship: r.relationship || null,
      })),
    );
  }

  // Ask the training contact to set them up on the training portal. Never holds up the accept.
  let training = '';
  try {
    const { result, contactName } = await sendTrainingRequest(supabase, club, input.application_id);
    if (result === 'sent') training = ` ${contactName ?? 'The training contact'} has been emailed to set them up on SSCPD.`;
    else if (result === 'failed') training = ' The SSCPD set-up email didn’t send; use “Send again” below.';
  } catch {
    training = ' The SSCPD set-up email didn’t send; use “Send again” below.';
  }

  revalidatePath(back);
  backWith(back, 'notice', (referees.length && !count
    ? 'Application accepted. Their referees have been added — send the requests when you’re ready.'
    : 'Application accepted.') + training);
}

/** HR's decision on a file the applicant sent: accept it, or send it back saying what's needed. */
export async function reviewApplicantFile(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      document_id: fields.uuid,
      decision: z.enum(['accepted', 'returned']),
      note: z.string().max(500).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase.rpc('review_applicant_file', {
    p_document: input.document_id,
    p_decision: input.decision,
    p_note: input.note ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back);
  backWith(back, 'notice', input.decision === 'accepted'
    ? 'File accepted. The applicant will see that on their page.'
    : 'Sent back. The applicant will see your note and can send a new copy.');
}

type NudgeTarget = { id: string; people: { first_name: string; email: string | null } };

/**
 * Remind applicants who are holding things up. With an application_id: that one person.
 * Without: everyone who is stuck. Nobody gets more than one reminder a day, and only
 * people we are actually waiting on are emailed.
 */
export async function nudgeApplicants(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/recruitment`);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid.optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data: journey, error } = await supabase.rpc('recruitment_journey', { p_org: club.id });
  if (error) backWith(back, 'error', friendlyError(error));

  const now = Date.now();
  const due = ((journey ?? []) as JourneyRow[]).filter((row) =>
    row.outcome === 'active' && nextMove(row)?.who === 'them' && canNudge(row, now)
    && (input.application_id ? row.application_id === input.application_id : isStuck(row, now)));
  if (due.length === 0) {
    backWith(back, 'notice', input.application_id
      ? 'No reminder sent: they’ve had one in the last day, or it’s our move.'
      : 'Nobody needs a reminder right now.');
  }

  const { data: people } = await supabase
    .from('applications')
    .select('id, people ( first_name, email )')
    .eq('org_id', club.id)
    .in('id', due.map((row) => row.application_id));
  const targets = new Map(((people ?? []) as unknown as NudgeTarget[]).map((a) => [a.id, a.people]));

  let sent = 0;
  for (const row of due.slice(0, 25)) {
    const person = targets.get(row.application_id);
    const email = person?.email?.toLowerCase();
    const todo = nextMove(row)?.text;
    if (!person || !email || !todo) continue;
    try {
      const result = await sendApplicantReminder(email, { firstName: person.first_name, clubName: club.name, todo: `${todo}.` });
      if (result !== 'sent') continue;
    } catch {
      continue;
    }
    await supabase.from('applicant_nudges').insert({ org_id: club.id, application_id: row.application_id });
    sent += 1;
  }

  revalidatePath(back);
  backWith(back, sent ? 'notice' : 'error', sent
    ? `${sent} reminder${sent === 1 ? '' : 's'} sent.`
    : 'The reminder couldn’t be sent. Check the email settings and try again.');
}

/** Email the training contact (again) to set this candidate up on the training portal. */
export async function requestTraining(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  let outcome: Awaited<ReturnType<typeof sendTrainingRequest>>;
  try {
    outcome = await sendTrainingRequest(supabase, club, input.application_id);
  } catch {
    backWith(back, 'error', 'The email couldn’t be sent. Please try again.');
  }
  revalidatePath(back);
  const who = outcome.contactName ?? 'The training contact';
  if (outcome.result === 'sent') backWith(back, 'notice', `${who} has been emailed to set them up on SSCPD.`);
  if (outcome.result === 'no-contact') backWith(back, 'error', 'No training contact is set. The owner can add one under Settings → Team & access → Training contact.');
  if (outcome.result === 'no-candidate-email') backWith(back, 'error', 'This applicant has no email address on their record, so there is nothing to send.');
  backWith(back, 'error', 'The email couldn’t be sent. Check the hub’s email settings and try again.');
}
