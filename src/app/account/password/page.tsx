import { redirect } from 'next/navigation';
import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { setPassword } from './actions';

export const metadata = { title: 'Choose a password' };

export default async function PasswordPage({ searchParams }: PageProps<object>) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect('/sign-in');

  // People who already have two-step sign-in must use it before changing their password.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
    redirect('/mfa/verify?next=/account/password');
  }

  const query = await searchParams;
  return (
    <Gate>
      <h1>Choose a password</h1>
      <p>At least 12 characters, with a capital letter, a lower-case letter and a number.</p>
      <Flash error={param(query.error)} />
      <form className="form" action={setPassword}>
        <Field label="New password">
          <input name="password" type="password" autoComplete="new-password" minLength={12} required />
        </Field>
        <Field label="Confirm password">
          <input name="confirm" type="password" autoComplete="new-password" minLength={12} required />
        </Field>
        <button className="button primary" type="submit">
          Save password
        </button>
      </form>
    </Gate>
  );
}
