import Link from 'next/link';
import { ArrowRight, CalendarDays, CalendarRange, ClipboardList, IdCard, Lock } from 'lucide-react';
import { Field, Flash } from '@/components/ui';
import { requestSignIn } from '@/app/sign-in/actions';

const offers = [
  { icon: CalendarRange, title: 'Your rota', text: 'Where you’re working and when, on your phone.' },
  { icon: CalendarDays, title: 'Leave and pay', text: 'Book time off and see what you’ve earned.' },
  { icon: IdCard, title: 'Your details and Onside ID', text: 'Keep your details right and show your ID at school.' },
  { icon: ClipboardList, title: 'Joining us?', text: 'Your application and next steps are here too.' },
];

/**
 * The sign-in page staff and candidates see (/sign-in and /apply/sign-in). One email box: the
 * database decides whether that person gets a code or a sign-in button, and the page says the
 * same thing either way. HR, recruiters and owners have their own clearly marked door.
 */
export function SignInWelcome({ next, notice, error }: { next?: string; notice?: string; error?: string }) {
  return (
    <div className="welcome is-signin">
      <section className="welcome-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <h1>Welcome to Onside<span className="stop">.</span></h1>
        <p>Everything for your work with us, in one place.</p>
        <OfferList />
      </section>
      <main className="welcome-form">
        <div className="welcome-stack">
          <div className="welcome-card">
            <h2>Sign in</h2>
            <p>Enter your email and we’ll send you a code or a sign-in button. There’s no password to remember.</p>
            <Flash notice={notice} error={error} />
            <form className="form" action={requestSignIn}>
              {next && <input type="hidden" name="next" value={next} />}
              <Field label="Your email">
                <input name="email" type="email" inputMode="email" autoComplete="email" enterKeyHint="send" required />
              </Field>
              <button className="button danger" type="submit">Send me a sign-in email</button>
            </form>
          </div>
          <Link className="door" href="/sign-in?with=password">
            <span className="door-icon"><Lock size={18} aria-hidden="true" /></span>
            <span>
              <strong>HR, recruitment and owners</strong>
              <small>Sign in with your password and authenticator app.</small>
            </span>
            <span className="door-go">HR sign-in <ArrowRight size={15} aria-hidden="true" /></span>
          </Link>
          {/* On a phone the list sits under the form, so the email box is the first thing you see. */}
          <div className="welcome-offers-below"><OfferList /></div>
        </div>
      </main>
    </div>
  );
}

function OfferList() {
  return (
    <ul className="welcome-steps">
      {offers.map((offer) => (
        <li key={offer.title}>
          <span className="welcome-icon"><offer.icon size={20} aria-hidden="true" /></span>
          <span>
            <strong>{offer.title}</strong>
            <small>{offer.text}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}
