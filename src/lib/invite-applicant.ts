import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { friendlyError } from '@/lib/actions';
import { linkApplicantLogin, sendApplicantInvite } from '@/lib/applicant-login';
import { env } from '@/lib/env';

type ApplicationRow = {
  id: string;
  people: { id: string; first_name: string; email: string | null; job_title: string | null };
  vacancies: { title: string } | null;
};

/**
 * Sends someone their application form: sets up their portal sign-in, creates the form and
 * emails the branded invitation. Shared by "Send application form" on an application and the
 * one-step "add and invite" on a person.
 *
 * Call only after requireMember(): it uses the caller's own session for everything the club's
 * rules cover, and the server-only sign-in helpers for the rest.
 */
export async function inviteToApply(
  supabase: SupabaseClient,
  club: { id: string; name: string },
  applicationId: string,
): Promise<{ ok: boolean; message: string }> {
  const { data } = await supabase
    .from('applications')
    .select('id, people ( id, first_name, email, job_title ), vacancies ( title )')
    .eq('id', applicationId)
    .eq('org_id', club.id)
    .maybeSingle();
  const application = data as unknown as ApplicationRow | null;
  if (!application) return { ok: false, message: 'Application not found.' };
  const email = application.people.email?.toLowerCase();
  if (!email) return { ok: false, message: 'Add their email address to their record first, then send the form.' };
  const roleTitle = application.vacancies?.title ?? application.people.job_title ?? 'General application';

  try {
    await linkApplicantLogin(application.people.id, email);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && error.message.includes('already linked')
        ? 'This person’s record is already linked to a different email sign-in.'
        : 'Couldn’t set up their sign-in. Please try again.',
    };
  }

  const { error } = await supabase.from('application_forms').insert({
    org_id: club.id,
    application_id: application.id,
    person_id: application.people.id,
    role_title: roleTitle,
    club_name: club.name,
  });
  if (error && error.code !== '23505') return { ok: false, message: friendlyError(error) };

  let result: 'sent' | 'team-member';
  try {
    result = await sendApplicantInvite(email, { firstName: application.people.first_name, clubName: club.name, roleTitle });
  } catch {
    return { ok: false, message: 'The form is ready, but the email couldn’t be sent. Use “Resend link” on their application in a minute.' };
  }

  await supabase
    .from('application_tasks')
    .update({ status: 'done' })
    .eq('application_id', application.id)
    .eq('key', 'application_pack')
    .neq('status', 'done');

  return {
    ok: true,
    message: result === 'team-member'
      ? `${application.people.first_name} is already on the team, so no link was emailed. They can sign in as usual and open ${env.siteUrl}/apply.`
      : `Application form emailed to ${email}.`,
  };
}
