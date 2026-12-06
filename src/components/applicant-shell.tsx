import Link from 'next/link';
import { LogOut, ShieldCheck } from 'lucide-react';
import { signOutApplicant } from '@/app/apply/actions';

/** Frame for the Onside portal (applicants and staff): same brand, no admin navigation. */
export function ApplicantShell({ email, children }: { email: string; children: React.ReactNode }) {
  return (
    <div className="shell t-brand">
      <a className="skip-link" href="#content">Skip to content</a>
      <header className="header">
        <Link className="brand" href="/apply" aria-label="Onside portal home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/onside-coaching-reverse.png" alt="" width={2048} height={884} />
          <span className="brand-lockup">
            <strong>Onside portal</strong>
            <span>Applications, documents and leave</span>
          </span>
        </Link>
        <div className="account">
          <span className="account-email" title={email}>
            <small>Signed in</small>
            {email}
          </span>
          <form action={signOutApplicant}>
            <button type="submit">
              <LogOut size={18} aria-hidden="true" />
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main id="content" className="main narrow">{children}</main>
      <footer className="footer">
        <strong>ONSIDE COACHING</strong>
        <span>
          <ShieldCheck size={15} aria-hidden="true" />
          Your details are only shared with the people handling your application
        </span>
      </footer>
    </div>
  );
}
