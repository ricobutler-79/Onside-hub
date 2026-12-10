import Link from 'next/link';
import { ArrowLeft, CalendarDays, ChevronRight, IdCard, KeyRound, School, ShieldCheck, Sun, UserRound } from 'lucide-react';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { safeNext } from '@/lib/safe-next';
import { requestCode, signIn } from './actions';

export const metadata = { title: 'Welcome' };

const inside = [
  { icon: CalendarDays, title: 'Rota', text: 'Your shifts day by day, and what’s coming up.' },
  { icon: IdCard, title: 'OnsideID', text: 'Your staff ID, ready to show at the school office.' },
  { icon: Sun, title: 'Annual leave', text: 'Your holiday, time off and holiday pay.' },
];

/**
 * The front door. It asks one question, "Who’s signing in?", and gives each answer its own way in:
 *  - On-site staff: an emailed one-time code or button, no password (?as=staff).
 *  - HR (owner, HR and recruiters): password, then the authenticator app (?as=hr).
 *  - School: the partner schools page, which emails a one-time link (/schools).
 * The choice only decides which form is shown. What anyone can see is decided after sign-in,
 * by requireMember() and the database, so picking the "wrong" door opens nothing extra.
 */
export default async function SignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const next = safeNext(param(query.next));
  const asParam = param(query.as);
  // ?with=password is the old address of the HR door; emails and bookmarks may still use it.
  const door = asParam === 'staff' ? 'staff' : asParam === 'hr' || param(query.with) === 'password' ? 'hr' : null;
  const onward = next === '/' ? '' : `&next=${encodeURIComponent(next)}`;
  const chooser = next === '/' ? '/sign-in' : `/sign-in?next=${encodeURIComponent(next)}`;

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
          {door === null && (
            <>
              <h2>Who’s signing in?</h2>
              <p className="welcome-lede">Choose the one that fits you and we’ll take you to the right sign-in.</p>
              <Flash notice={param(query.notice)} error={param(query.error)} />
              <nav className="welcome-doors" aria-label="Who’s signing in">
                <Link className="welcome-door t-rota" href={`/sign-in?as=staff${onward}`}>
                  <span className="welcome-door-icon"><UserRound size={20} aria-hidden="true" /></span>
                  <span>
                    <strong>On-site staff</strong>
                    <small>Coaches and club staff. Your rota, OnsideID and leave.</small>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
                <Link className="welcome-door t-people" href={`/sign-in?as=hr${onward}`}>
                  <span className="welcome-door-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
                  <span>
                    <strong>HR</strong>
                    <small>Owners, HR and recruiters. Password and authenticator app.</small>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
                <Link className="welcome-door t-finance" href="/schools">
                  <span className="welcome-door-icon"><School size={20} aria-hidden="true" /></span>
                  <span>
                    <strong>School</strong>
                    <small>Partner schools. Your profit share statements.</small>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </nav>
              <p className="welcome-foot">
                <ShieldCheck size={13} aria-hidden="true" /> Each sign-in only opens what’s yours to see.
              </p>
            </>
          )}
          {door === 'hr' && (
            <>
              <Link className="welcome-back" href={chooser}><ArrowLeft size={14} aria-hidden="true" /> Not HR? Choose again</Link>
              <h2>HR sign-in</h2>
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
          )}
          {door === 'staff' && (
            <>
              <Link className="welcome-back" href={chooser}><ArrowLeft size={14} aria-hidden="true" /> Not on-site staff? Choose again</Link>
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
