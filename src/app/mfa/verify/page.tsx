import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { safeNext } from '@/lib/safe-next';
import { verifySignIn } from '../actions';

export const metadata = { title: 'Enter your code' };

export default async function MfaVerifyPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const next = safeNext(param(query.next));

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect('/sign-in');

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === 'aal2') redirect(next);
  if (aal?.nextLevel !== 'aal2') redirect('/mfa/setup');

  return (
    <Gate>
      <h1>Enter your code</h1>
      <p>Open your authenticator app and enter the 6-digit code for Onside Hub.</p>
      <Flash error={param(query.error)} />
      <form className="form" action={verifySignIn}>
        <input type="hidden" name="next" value={next} />
        <Field label="6-digit code">
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            autoFocus
            required
          />
        </Field>
        <button className="button primary" type="submit">
          Verify
        </button>
      </form>
      <div className="links">
        <span className="muted small">Lost your phone? Ask your club owner to reset your access.</span>
        <Link href="/sign-in">Back</Link>
      </div>
    </Gate>
  );
}
