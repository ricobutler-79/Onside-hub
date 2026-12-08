import Link from 'next/link';
import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { requestCode, signIn } from './actions';

export const metadata = { title: 'Sign in' };

/**
 * Two ways in. Most of the team: an emailed one-time code, no password. Owner, HR and
 * recruiters: password, then the authenticator app.
 */
export default async function SignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const next = param(query.next) ?? '/';
  const withPassword = param(query.with) === 'password';

  if (withPassword) {
    return (
      <Gate>
        <h1>HR and owner sign-in</h1>
        <p>Enter your password, then the code from your authenticator app.</p>
        <Flash notice={param(query.notice)} error={param(query.error)} />
        <form className="form" action={signIn}>
          <input type="hidden" name="next" value={next} />
          <Field label="Email">
            <input name="email" type="email" autoComplete="username" required />
          </Field>
          <Field label="Password">
            <input name="password" type="password" autoComplete="current-password" required />
          </Field>
          <button className="button primary" type="submit">
            Continue
          </button>
        </form>
        <div className="links">
          <Link href="/forgot-password">Forgotten your password?</Link>
          <Link href="/sign-in">Use an emailed code</Link>
        </div>
      </Gate>
    );
  }

  return (
    <Gate>
      <h1>Sign in</h1>
      <p>Enter your work email and we’ll send you a one-time code. There’s no password to remember.</p>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <form className="form" action={requestCode}>
        <input type="hidden" name="next" value={next} />
        <Field label="Email">
          <input name="email" type="email" autoComplete="email" required />
        </Field>
        <button className="button primary" type="submit">
          Email me a code
        </button>
      </form>
      <div className="links">
        <span className="muted small">HR or owner?</span>
        <Link href="/sign-in?with=password">Sign in with your password</Link>
      </div>
    </Gate>
  );
}
