import { BadgeCheck, Lock, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { ApplicantShell } from '@/components/applicant-shell';
import { SubmitButton } from '@/components/submit-button';
import { BackLink, Field, Flash, PageHeading, Panel, param, type PageProps } from '@/components/ui';
import { requireApplicant } from '@/lib/auth';
import { env } from '@/lib/env';
import { formatDate } from '@/lib/labels';
import { confirmMyDetails } from '../actions';

export const metadata = { title: 'Your details' };

type MyDetails = {
  person_id: string; club: string; first_name: string; last_name: string; email: string | null; job_title: string | null;
  phone: string | null; date_of_birth: string | null; home_address: string | null; emergency_contact: string | null;
  confirmed_at: string | null;
};

/** Staff: check the details the club holds about you, correct anything that's wrong and confirm them. */
export default async function MyDetailsPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  const { supabase, email } = await requireApplicant();
  // The database returns only the signed-in person's own record(s).
  const { data } = await supabase.rpc('my_details');
  const records = (data ?? []) as MyDetails[];

  return (
    <ApplicantShell email={email}>
      <BackLink href="/apply">Onside portal</BackLink>
      <PageHeading eyebrow="Onside portal" title="Your details" />
      <Flash notice={param(query.notice)} error={param(query.error)} />

      {records.length === 0 && (
        <Panel title="Nothing to check yet">
          <p className="empty">
            There isn’t a staff record linked to {email}. If you work for Onside and expected to see your details here, ask HR to check
            the email address on your record.
          </p>
        </Panel>
      )}

      {records.map((r) => (
        <form className="dc" action={confirmMyDetails} key={r.person_id}>
          <input type="hidden" name="person_id" value={r.person_id} />

          <section className={`dc-status ${r.confirmed_at ? 'is-done' : ''}`}>
            <span className="dc-status-icon">{r.confirmed_at ? <BadgeCheck size={22} aria-hidden="true" /> : <ShieldCheck size={22} aria-hidden="true" />}</span>
            <div>
              <h2>{r.confirmed_at ? 'Your details are confirmed' : `Hi ${r.first_name}, please check your details`}</h2>
              <p>
                {r.confirmed_at
                  ? `Confirmed on ${formatDate(r.confirmed_at)}. If anything changes, update it here and confirm again.`
                  : 'It takes about two minutes. Only you and the people who manage HR can see these.'}
              </p>
            </div>
          </section>

          <fieldset className="af-section">
            <legend><span className="af-step"><UserRound size={15} aria-hidden="true" /></span>About you</legend>
            <dl className="dc-fixed">
              <div><dt>Name</dt><dd>{r.first_name} {r.last_name}</dd></div>
              <div><dt>Email</dt><dd>{r.email ?? '—'}</dd></div>
              <div><dt>Role</dt><dd>{r.job_title ?? '—'}</dd></div>
              <div><dt>Club</dt><dd>{r.club}</dd></div>
            </dl>
            <p className="dc-locked"><Lock size={13} aria-hidden="true" /> Your name, email and role are set by HR. If one is wrong, tell your manager and we’ll put it right. Your email is how you sign in, so we change it for you.</p>
          </fieldset>

          <fieldset className="af-section">
            <legend><span className="af-step"><Phone size={15} aria-hidden="true" /></span>Your contact details</legend>
            <div className="dc-grid">
              <Field label="Mobile number">
                <input name="phone" type="tel" inputMode="tel" autoComplete="tel" enterKeyHint="next" defaultValue={r.phone ?? ''} maxLength={30} required />
              </Field>
              <Field label="Date of birth">
                <input name="date_of_birth" type="date" autoComplete="bday" defaultValue={r.date_of_birth ?? ''} min="1900-01-01" required />
              </Field>
              <div className="dc-wide">
                <Field label="Home address" hint="House number and street, town and postcode.">
                  <textarea name="home_address" autoComplete="street-address" enterKeyHint="next" defaultValue={r.home_address ?? ''} maxLength={300} rows={3} required />
                </Field>
              </div>
              <div className="dc-wide">
                <Field label="Emergency contact" hint="Their name, how you know them and their phone number.">
                  <input name="emergency_contact" enterKeyHint="done" defaultValue={r.emergency_contact ?? ''} maxLength={200} placeholder="e.g. Sam Smith, mum, 07700 900123" required />
                </Field>
              </div>
            </div>
          </fieldset>

          <section className="dc-confirm">
            <label className="checkbox af-agree">
              <input type="checkbox" name="correct" required />
              <span>These details are correct and up to date.</span>
            </label>
            <SubmitButton className="button danger" pendingText="Saving…">
              <BadgeCheck size={18} aria-hidden="true" /> {r.confirmed_at ? 'Confirm again' : 'Confirm my details'}
            </SubmitButton>
          </section>
        </form>
      ))}

      {records.length > 0 && (
        <section className="dc-back">
          <h2>Coming back later</h2>
          <p>
            Go to <strong>{env.siteUrl.replace(/^https?:\/\//, '')}/apply/sign-in</strong> and enter <strong>{email}</strong>. We’ll email you a sign-in button each
            time, so there’s no password to remember. Your rota, annual leave, pay and Onside ID will be here too as we switch each one on.
          </p>
        </section>
      )}
    </ApplicantShell>
  );
}
