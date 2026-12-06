'use server';

// Staff actions for the applicant portal: invite, resend the sign-in link, and
// accept or send back a submitted form.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ADMIN_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { linkApplicantLogin, sendApplicantInvite, sendApplicantLink } from '@/lib/applicant-login';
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

  revalidatePath(back);
  backWith(back, 'notice', referees.length && !count
    ? 'Application accepted. Their referees have been added — send the requests when you’re ready.'
    : 'Application accepted.');
}
