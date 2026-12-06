import Link from 'next/link';
import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { requestPasswordReset } from '@/app/sign-in/actions';

export const metadata = { title: 'Reset your password' };

export default async function ForgotPasswordPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  return (
    <Gate>
      <h1>Reset your password</h1>
      <p>We’ll email you a link to choose a new one.</p>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <form className="form" action={requestPasswordReset}>
        <Field label="Email">
          <input name="email" type="email" autoComplete="username" required />
        </Field>
        <button className="button primary" type="submit">
          Send reset link
        </button>
      </form>
      <div className="links">
        <Link href="/sign-in">Back to sign in</Link>
      </div>
    </Gate>
  );
}
