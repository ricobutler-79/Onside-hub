import Link from 'next/link';
import { CalendarDays, IdCard, KeyRound, ShieldCheck, Sun } from 'lucide-react';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { requestCode, signIn } from './actions';

export const metadata = { title: 'Welcome' };

const inside = [
  { icon: CalendarDays, title: 'Rota', text: 'Your shifts day by day, and what’s coming up.' },
  { icon: IdCard, title: 'OnsideID', text: 'Your staff ID, ready to show at the school office.' },
  { icon: Sun, title: 'Annual leave', text: 'Your holiday, time off and holiday pay.' },
];

/**
 * The front door. Two ways in, shown as two clear routes. Staff: an emailed one-time code, no
 * password. Owner, HR and recruiters ("HR access"): password, then the authenticator app.
 */
export default async function SignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const next = param(query.next) ?? '/';
  const withPassword = param(query.with) === 'password';

  return (
    <div className="welcome is-team">
      <section className="welcome-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <h1>Welcome to Onside<span className="stop">.</span></h1>
        <p className="welcome-kicker">Your employee portal</p>
        <p className="welcome-tagline">Your rota, your OnsideID and your annual leave, all in one place.</p>
        <ul className="welcome-steps">
          {inside.map((item) => (
            <li key={item.title}>
              <span className="welcome-icon"><item.icon size={20} aria-hidden="true" /></span>
              <span>
                <strong>{item.title}</strong>
                <small>{item.text}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <main className="welcome-form">
        <div className="welcome-card">
          <nav className="welcome-routes" aria-label="How you sign in">
            <Link href="/sign-in" aria-current={withPassword ? undefined : 'page'}>Staff</Link>
            <Link href="/sign-in?with=password" aria-current={withPassword ? 'page' : undefined}>HR access</Link>
          </nav>
          {withPassword ? (
            <>
              <h2>HR access</h2>
              <p>For owners, HR and recruiters. Enter your password, then the code from your authenticator app.</p>
              <Flash notice={param(query.notice)} error={param(query.error)} />
              <form className="form" action={signIn}>
                <input type="hidden" name="next" value={next} />
                <Field label="Email">
                  <input name="email" type="email" autoComplete="username" required />
                </Field>
                <Field label="Password">
                  <input name="password" type="password" autoComplete="current-password" required />
                </Field>
                <button className="button primary" type="submit">Continue</button>
              </form>
              <p className="welcome-foot">
                <KeyRound size={13} aria-hidden="true" /> <Link href="/forgot-password">Forgotten your password?</Link>
              </p>
            </>
          ) : (
            <>
              <h2>Staff sign-in</h2>
              <p>Enter your email and we’ll send you a code or a sign-in button. There’s no password to remember.</p>
              <Flash notice={param(query.notice)} error={param(query.error)} />
              <form className="form" action={requestCode}>
                <input type="hidden" name="next" value={next} />
                <Field label="Work email">
                  <input name="email" type="email" autoComplete="email" required />
                </Field>
                <button className="button danger" type="submit">Send me a sign-in email</button>
              </form>
              <p className="welcome-foot">
                <ShieldCheck size={13} aria-hidden="true" /> Only you can see your own details.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
