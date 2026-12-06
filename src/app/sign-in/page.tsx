import Link from 'next/link';
import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { signIn } from './actions';

export const metadata = { title: 'Sign in' };

export default async function SignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  return (
    <Gate>
      <h1>Sign in</h1>
      <p>Onside Hub is for invited team members only.</p>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <form className="form" action={signIn}>
        <input type="hidden" name="next" value={param(query.next) ?? '/'} />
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
      </div>
    </Gate>
  );
}
