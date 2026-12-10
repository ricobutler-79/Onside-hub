import Link from 'next/link';
import { ArrowLeft, BadgeCheck, CalendarDays, ChevronRight, IdCard, KeyRound, LockKeyhole, School, ShieldCheck, Sun, UserPlus, UserRound } from 'lucide-react';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { safeNext } from '@/lib/safe-next';
import { requestCode, signIn } from './actions';

export const metadata = { title: 'Welcome' };

/**
 * The brand panel says who the page is for, so it changes with the door:
 *  - no door yet: the whole hub, one line per audience, colour-keyed to the three doors;
 *  - staff door: the employee portal;
 *  - HR door: recruitment and compliance.
 * Schools have their own page (/schools) with their own panel.
 */
const panels = {
  chooser: {
    kicker: 'The Onside Hub',
    tagline: 'One place for our coaches, our office team and our partner schools.',
    items: [
      { icon: UserRound, theme: 't-rota', title: 'Coaches and club staff', text: 'Your rota, your OnsideID and your annual leave.' },
      { icon: ShieldCheck, theme: 't-people', title: 'HR and recruitment', text: 'New starters, staff checks and compliance.' },
      { icon: School, theme: 't-finance', title: 'Partner schools', text: 'Your monthly profit share statements.' },
    ],
  },
  staff: {
    kicker: 'Your employee portal',
    tagline: 'Your rota, your OnsideID and your annual leave, all in one place.',
    items: [
      { icon: CalendarDays, theme: 't-rota', title: 'Rota', text: 'Your shifts day by day, and what’s coming up.' },
      { icon: IdCard, theme: 't-rota', title: 'OnsideID', text: 'Your staff ID, ready to show at the school office.' },
      { icon: Sun, theme: 't-rota', title: 'Annual leave', text: 'Your holiday, time off and holiday pay.' },
    ],
  },
  hr: {
    kicker: 'HR and recruitment',
    tagline: 'Safer recruitment and staff compliance for every club.',
    items: [
      { icon: UserPlus, theme: 't-people', title: 'Recruitment', text: 'Applications, checks and contracts for new starters.' },
      { icon: BadgeCheck, theme: 't-people', title: 'Staff passports', text: 'Every check and qualification at a glance.' },
      { icon: LockKeyhole, theme: 't-people', title: 'Private records', text: 'Sensitive documents ask for your authenticator code.' },
    ],
  },
};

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
  const panel = panels[door ?? 'chooser'];

  return (
    <div className={door === null ? 'welcome is-team is-chooser' : 'welcome is-team'}>
      <section className="welcome-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <h1>Welcome to Onside<span className="stop">.</span></h1>
        <p className="welcome-kicker">{panel.kicker}</p>
        <p className="welcome-tagline">{panel.tagline}</p>
        <ul className="welcome-steps">
          {panel.items.map((item) => (
            <li key={item.title} className={item.theme}>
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
                    <small>Coaches and club staff. We email you a sign-in code.</small>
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
                    <small>Partner schools. We email you a secure link.</small>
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
