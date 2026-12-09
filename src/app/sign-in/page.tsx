import Link from 'next/link';
import { ArrowRight, KeyRound, ShieldCheck, Smartphone, UsersRound } from 'lucide-react';
import { SignInWelcome } from '@/components/sign-in-welcome';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { signIn } from './actions';

const hrSteps = [
  { icon: KeyRound, title: 'Your password', text: 'The one you set up when you were invited.' },
  { icon: Smartphone, title: 'Your authenticator app', text: 'The 6-digit code for Onside Hub. First time? We’ll help you set it up.' },
  { icon: ShieldCheck, title: 'Records stay locked', text: 'ID, right-to-work and DBS documents ask for a fresh code to open.' },
];

export const metadata = { title: 'Sign in' };

/**
 * Two ways in. Staff and candidates: an email (a code or a sign-in button), no password.
 * Owner, HR and recruiters: password, then the authenticator app (?with=password).
 */
export default async function SignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const next = param(query.next);

  if (param(query.with) !== 'password') {
    return <SignInWelcome next={next} notice={param(query.notice)} error={param(query.error)} />;
  }

  return (
    <div className="welcome is-hr">
      <section className="welcome-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <h1>HR and admin access<span className="stop">.</span></h1>
        <p>This side of the hub holds DBS, identity and right-to-work records, so it takes two steps.</p>
        <ol className="welcome-steps">
          {hrSteps.map((step) => (
            <li key={step.title}>
              <span className="welcome-icon"><step.icon size={20} aria-hidden="true" /></span>
              <span>
                <strong>{step.title}</strong>
                <small>{step.text}</small>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <main className="welcome-form">
        <div className="welcome-stack">
          <div className="welcome-card">
            <h2>HR sign-in</h2>
            <p>For HR managers, recruiters and owners.</p>
            <Flash notice={param(query.notice)} error={param(query.error)} />
            <form className="form" action={signIn}>
              <input type="hidden" name="next" value={next ?? '/'} />
              <Field label="Email">
                <input name="email" type="email" inputMode="email" autoComplete="username" required />
              </Field>
              <Field label="Password">
                <input name="password" type="password" autoComplete="current-password" enterKeyHint="go" required />
              </Field>
              <button className="button primary" type="submit">Continue</button>
            </form>
            <div className="links">
              <Link href="/forgot-password">Forgotten your password?</Link>
            </div>
          </div>
          <Link className="door" href="/sign-in">
            <span className="door-icon"><UsersRound size={18} aria-hidden="true" /></span>
            <span>
              <strong>Not in HR?</strong>
              <small>Staff and candidates sign in with an email, no password.</small>
            </span>
            <span className="door-go">Staff sign-in <ArrowRight size={15} aria-hidden="true" /></span>
          </Link>
        </div>
      </main>
    </div>
  );
}
