import { Gate } from '@/components/gate';
import { Field, Flash, param, type PageProps } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { referenceQuestions } from '@/lib/reference-questions';
import { submitReference } from './actions';

export const metadata = { title: 'Reference request' };

type FormDetails = { organisation: string; candidate: string; role: string | null; referee: string };

export default async function ReferencePage({ params, searchParams }: PageProps<{ token: string }>) {
  const { token } = await params;
  const query = await searchParams;

  const supabase = await createClient();
  const { data } = /^[0-9a-f]{64}$/.test(token)
    ? await supabase.rpc('reference_form', { p_token: token })
    : { data: null };
  const details = data as FormDetails | null;

  if (!details) {
    return (
      <Gate>
        <h1>This link isn’t available</h1>
        <p>It may have expired or already been used. Please contact the organisation that asked for the reference.</p>
      </Gate>
    );
  }

  return (
    <Gate>
      <h1>Reference for {details.candidate}</h1>
      <p>
        Dear {details.referee}, {details.organisation} has asked for a reference
        {details.role ? ` for the role of ${details.role}` : ''}. This role involves working with children, so
        please answer fully and honestly. Your answers are shared only with the people handling this application.
      </p>
      <Flash error={param(query.error)} />
      <form className="form" action={submitReference}>
        <input type="hidden" name="token" value={token} />
        {referenceQuestions.map((q) => (
          <Field key={q.key} label={`${q.label}${q.required ? '' : ' (optional)'}`}>
            {q.kind === 'yesno' ? (
              <select name={q.key} required={q.required} defaultValue="">
                <option value="" disabled>Choose…</option>
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            ) : q.kind === 'long' ? (
              <textarea name={q.key} required={q.required} maxLength={3000} />
            ) : (
              <input name={q.key} required={q.required} maxLength={200} />
            )}
          </Field>
        ))}
        <button className="button primary" type="submit">
          Submit reference
        </button>
      </form>
    </Gate>
  );
}
