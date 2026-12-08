import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';

/**
 * Privileged client that BYPASSES row level security. Used only for:
 *  - team invitations and two-step resets (src/app/[club]/team/actions.ts),
 *    after requireMember() has proved the caller is the club owner;
 *  - Zinc (src/lib/zinc.ts and the webhook): reading a club's Zinc keys from
 *    Vault and recording Zinc's results through apply_zinc_update();
 *  - applicant sign-in (src/lib/applicant-login.ts): finding or creating an
 *    applicant's login and linking it to their person record;
 *  - team code sign-in (src/lib/team-login.ts): asking team_sign_in_method() whether an
 *    email may be sent a one-time code (staff role only), before anyone is signed in;
 *  - the daily recruitment update (src/app/api/cron/recruitment-digest): reading
 *    recruitment_digest(), a server-only function, from the scheduled job;
 *  - the OnsideID school check (src/app/check/[club]/actions.ts): downloading
 *    the one staff photo that check_staff_id() has just returned for a
 *    correct passcode and DBS number. Nothing else.
 * Do not use it to read or write any other data.
 */
export function createAdminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('Missing SUPABASE_SECRET_KEY. See .env.example.');

  return createClient(env.supabaseUrl, secret, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
