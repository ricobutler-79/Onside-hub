import Link from 'next/link';
import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { safeNext } from '@/lib/safe-next';
import { verifyCode } from '../actions';

export const metadata = { title: 'Enter your code' };

/** Second step of code sign-in. Says the same thing whether or not a code was sent. */
export default async function SignInCodePage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const next = safeNext(param(query.next));
  return (
    <Gate>
      <h1>Check your email</h1>
      <p>
        We’ve sent you a sign-in email. It can take a minute, and it’s worth a look in junk.
      </p>
      <ul className="code-help">
        <li><strong>Got a button?</strong> Tap it and you’re in. You can close this page.</li>
        <li><strong>Got a 6-digit code?</strong> Type it in below.</li>
      </ul>
      <Flash error={param(query.error)} />
      <form className="form" action={verifyCode}>
        <input type="hidden" name="next" value={next} />
        <Field label="Code from the email">
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6,8}"
            maxLength={8}
            autoFocus
            required
          />
        </Field>
        <button className="button primary" type="submit">
          Sign in
        </button>
      </form>
      <div className="links">
        <Link href="/sign-in">Send again</Link>
        <Link href="/sign-in?with=password">HR sign-in</Link>
      </div>
    </Gate>
  );
}
