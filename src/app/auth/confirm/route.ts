import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { safeNext } from '@/lib/safe-next';

// Landing point for emailed links (see supabase/templates). Exchanges the
// one-time token for a session. Password resets, and invitations for owner, HR and
// recruiters, go on to choose a password. Team members with the staff role need no
// password, so they go straight in. Applicants' sign-in links go to the applicant portal,
// or to the portal page the link names (?next=/apply/...).
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');

  if (tokenHash && (type === 'invite' || type === 'recovery' || type === 'email')) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      const { data: rows } = await supabase.from('memberships').select('role');
      const roles = ((rows ?? []) as { role: string }[]).map((row) => row.role);
      const staffOnly = roles.length > 0 && roles.every((role) => role === 'staff');
      // An emailed sign-in link may name a page of the Onside portal to open (e.g. "check your details").
      const next = safeNext(url.searchParams.get('next'), '');
      const portalPage = type === 'email' && /^\/apply(\/[a-z0-9/-]*)?$/.test(next) ? next : null;
      const onward = type === 'recovery' ? '/account/password'
        : portalPage ? portalPage
        : staffOnly ? '/'
        : type === 'email' ? '/apply' : '/account/password';
      return NextResponse.redirect(new URL(onward, url.origin));
    }
  }

  const failed = new URL(type === 'email' ? '/apply/sign-in' : '/sign-in', url.origin);
  failed.searchParams.set('error', 'That link has expired or has already been used.');
  return NextResponse.redirect(failed);
}
