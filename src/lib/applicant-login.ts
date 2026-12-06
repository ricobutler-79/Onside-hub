import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { env } from '@/lib/env';

/**
 * Applicants sign in with a one-time link emailed by Supabase. Team members are
 * never sent one: they must use password + authenticator app.
 */
export async function sendApplicantLink(email: string): Promise<'sent' | 'team-member'> {
  const { data: isTeam, error } = await createAdminClient().rpc('is_team_email', { p_email: email });
  if (error) throw new Error('Could not check the email address');
  if (isTeam) return 'team-member';

  const anonymous = createClient(env.supabaseUrl, env.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: sendError } = await anonymous.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false }, // only invited applicants have a login
  });
  if (sendError) throw new Error('Could not send the sign-in link');
  return 'sent';
}

/** Find or create the applicant's login and link it to their person record. */
export async function linkApplicantLogin(personId: string, email: string): Promise<void> {
  const admin = createAdminClient();
  const { data: existing } = await admin.rpc('user_id_for_email', { p_email: email });
  let userId = existing as string | null;
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw new Error('Could not create the applicant’s sign-in');
    userId = data.user.id;
  }
  const { error } = await admin.rpc('link_person_login', { p_person: personId, p_user: userId });
  if (error) throw new Error(error.message);
}

/**
 * Give a school contact a portal login (created if needed) and link it to the
 * contact. Call only after the contact row was inserted under the finance
 * user's own permissions. Team members keep their password + authenticator sign-in.
 */
export async function linkSchoolLogin(contactId: string, email: string): Promise<'linked' | 'team-member'> {
  const admin = createAdminClient();
  const { data: isTeam, error: teamError } = await admin.rpc('is_team_email', { p_email: email });
  if (teamError) throw new Error('Could not check the email address');
  if (isTeam) return 'team-member';
  const { data: existing } = await admin.rpc('user_id_for_email', { p_email: email });
  let userId = existing as string | null;
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw new Error('Could not create the school contact’s sign-in');
    userId = data.user.id;
  }
  const { error } = await admin.rpc('link_school_login', { p_contact: contactId, p_user: userId });
  if (error) throw new Error(error.message);
  return 'linked';
}
