import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';

/**
 * Privileged client that BYPASSES row level security. Used only for:
 *  - team invitations and two-step resets (src/app/[club]/team/actions.ts),
 *    after requireMember() has proved the caller is the club owner;
 *  - Zinc (src/lib/zinc.ts and the webhook): reading a club's Zinc keys from
 *    Vault and recording Zinc's results through apply_zinc_update() (the
 *    daily /api/cron/zinc-sync also lists the unfinished checks to refresh);
 *  - the weekly file backup (src/lib/file-backup.ts): copying uploaded files into
 *    the private files-backup bucket, which has no policies;
 *  - applicant sign-in (src/lib/applicant-login.ts): finding or creating an
 *    applicant's login and linking it to their person record;
 *  - staff invitations to check their details (src/lib/staff-invite.ts): the same
 *    find-or-create and link, for current staff, after requireMember() has proved the
 *    caller is an HR manager or owner;
 *  - team code sign-in (src/lib/team-login.ts): asking team_sign_in_method() whether an
 *    email may be sent a one-time code (staff role only), before anyone is signed in;
 *  - the daily recruitment update (src/app/api/cron/recruitment-digest): reading
 *    recruitment_digest(), a server-only function, from the scheduled job;
 *  - the rota's "email the school" (src/lib/staff-change-notice.ts): reading the new person's DBS
 *    number and date from staff_change_notice_details(), a server-only function, straight into
 *    the email, after staff_change_notice() has shown the signed-in person may send it;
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
