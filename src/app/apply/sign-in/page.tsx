import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { requestApplicantLink } from '../actions';

export const metadata = { title: 'Your application' };

export default async function ApplicantSignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  return (
    <Gate>
      <h1>Your application</h1>
      <p>Enter the email address you applied with. We’ll send you a link to open your application.</p>
      <Flash notice={param(query.notice)} error={param(query.error)} />
      <form className="form" action={requestApplicantLink}>
        <Field label="Email">
          <input name="email" type="email" autoComplete="email" required />
        </Field>
        <button className="button primary" type="submit">
          Email me a link
        </button>
      </form>
    </Gate>
  );
}
