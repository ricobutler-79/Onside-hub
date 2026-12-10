import Link from 'next/link';
import { ArrowLeft, FileDown, FileText, ShieldCheck } from 'lucide-react';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { requestSchoolLink } from './actions';

export const metadata = { title: 'School partners' };

const points = [
  { icon: FileText, title: 'Your monthly statements', text: 'Income, costs and your school’s share, set out as a profit and loss for each month.' },
  { icon: FileDown, title: 'Download as PDF', text: 'Every statement is ready to save, print or pass to your business manager.' },
  { icon: ShieldCheck, title: 'Read-only and private', text: 'You see your own school’s published statements and nothing else.' },
];

/**
 * The front door for partner schools: a link by email (no password) into their statements.
 * This page shows nothing private; the portal it leads to decides what each person can see.
 */
export default async function SchoolsPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  return (
    <div className="welcome t-finance">
      <section className="welcome-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <h1>School partners<span className="stop">.</span></h1>
        <p>Your profit share statements from Onside, in one place.</p>
        <ol className="welcome-steps">
          {points.map((point) => (
            <li key={point.title}>
              <span className="welcome-icon"><point.icon size={20} aria-hidden="true" /></span>
              <span>
                <strong>{point.title}</strong>
                <small>{point.text}</small>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <main className="welcome-form">
        <div className="welcome-card">
          <Link className="welcome-back" href="/sign-in"><ArrowLeft size={14} aria-hidden="true" /> Not a school? Choose again</Link>
          <h2>Sign in to your statements</h2>
          <p>Enter the email address Onside has for you. We’ll send you a secure link, so there’s no password to remember.</p>
          <Flash notice={param(query.notice)} error={param(query.error)} />
          {signedIn && <Link className="button secondary spaced-bottom" href="/apply">You’re signed in · open your statements</Link>}
          <form className="form" action={requestSchoolLink}>
            <Field label="School email">
              <input name="email" type="email" autoComplete="email" required />
            </Field>
            <button className="button accent" type="submit">Email me a link</button>
          </form>
          <p className="small muted spaced-top">
            <ShieldCheck size={13} aria-hidden="true" /> The link works once and only for the person it was sent to.
            If it doesn’t arrive, ask your Onside contact to check the address they hold for you.
          </p>
        </div>
      </main>
    </div>
  );
}
