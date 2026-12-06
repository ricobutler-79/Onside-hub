import { ClipboardList, FileSignature, ShieldCheck } from 'lucide-react';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { requestApplicantLink } from '../actions';

export const metadata = { title: 'Join the Onside team' };

const steps = [
  { icon: ClipboardList, title: 'Tell us about you', text: 'Your details, experience and referees. About 15 minutes, and you can save and come back.' },
  { icon: ShieldCheck, title: 'We complete your checks', text: 'References, identity, right to work and DBS, as for everyone who works with children.' },
  { icon: FileSignature, title: 'Sign and get started', text: 'Read and sign your documents online, then we’ll confirm your start.' },
];

/** The first page a candidate sees: what to expect, and a link by email to get in (no password). */
export default async function ApplicantSignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  return (
    <div className="welcome">
      <section className="welcome-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <h1>Join the Onside team<span className="stop">.</span></h1>
        <p>Your application, documents and next steps in one place.</p>
        <ol className="welcome-steps">
          {steps.map((step) => (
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
        <div className="welcome-card">
          <h2>Open your application</h2>
          <p>Enter the email address we invited you on. We’ll send you a secure link, so there’s no password to remember.</p>
          <Flash notice={param(query.notice)} error={param(query.error)} />
          <form className="form" action={requestApplicantLink}>
            <Field label="Email">
              <input name="email" type="email" autoComplete="email" required />
            </Field>
            <button className="button danger" type="submit">Email me a link</button>
          </form>
          <p className="small muted spaced-top">
            <ShieldCheck size={13} aria-hidden="true" /> Your details are only shared with the people handling your application.
          </p>
        </div>
      </main>
    </div>
  );
}
