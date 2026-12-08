import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { env } from '@/lib/env';

/**
 * Team sign-in by emailed one-time code.
 *
 * Team members whose role is "staff" (including those given finance or operations access)
 * sign in with a code sent to their email address, with no password. Owner, HR manager and
 * recruiter are never sent one: they use password + authenticator app, and the database
 * gives their roles nothing without it (app.has_role, app.trusted_session).
 *
 * Returns nothing on purpose, so the page can say the same thing whoever asked.
 */
export async function sendTeamCode(email: string): Promise<void> {
  const { data: method, error } = await createAdminClient().rpc('team_sign_in_method', { p_email: email });
  if (error || method !== 'code') return;

  const anonymous = createClient(env.supabaseUrl, env.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await anonymous.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
}

/** Cookie that carries the email from "send me a code" to "enter the code" (never in the URL). */
export const CODE_EMAIL_COOKIE = 'hub-code-email';
