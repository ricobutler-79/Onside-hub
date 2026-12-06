import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Landing point for emailed links (see supabase/templates). Exchanges the
// one-time token for a session. Team invitations and password resets go on to
// choose a password; applicants' sign-in links go to the applicant portal.
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');

  if (tokenHash && (type === 'invite' || type === 'recovery' || type === 'email')) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      return NextResponse.redirect(new URL(type === 'email' ? '/apply' : '/account/password', url.origin));
    }
  }

  const failed = new URL(type === 'email' ? '/apply/sign-in' : '/sign-in', url.origin);
  failed.searchParams.set('error', 'That link has expired or has already been used.');
  return NextResponse.redirect(failed);
}
