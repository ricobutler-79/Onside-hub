import { ShieldCheck } from 'lucide-react';
import { Flash, param, type PageProps } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { RATINGS, REFERENCE_GROUPS, referenceGroupLabels, referenceQuestions } from '@/lib/reference-questions';
import { submitReference } from './actions';

export const metadata = { title: 'Reference request' };

type FormDetails = { organisation: string; candidate: string; role: string | null; referee: string };

/**
 * The referee's form. No account: the one-time link is the only key. Laid out in short
 * sections so it can be done on a phone in a few minutes, with taps for ratings and yes/no.
 */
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
      <div className="refpage">
        <header className="refpage-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        </header>
        <main className="refpage-main">
          <section className="ref-card">
            <h1>This link isn’t available</h1>
            <p>It may have expired or already been used. Please contact the organisation that asked for the reference.</p>
          </section>
        </main>
      </div>
    );
  }

  const sections = REFERENCE_GROUPS.map((group) => ({ group, questions: referenceQuestions.filter((q) => q.group === group) }));

  return (
    <div className="refpage">
      <header className="refpage-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
        <span>Reference request</span>
      </header>
      <main className="refpage-main">
        <section className="ref-card ref-intro">
          <p className="ref-hello">Dear {details.referee},</p>
          <h1>A reference for {details.candidate}</h1>
          <p>
            {details.candidate} has applied to {details.organisation}{details.role ? ` as ${details.role}` : ''} and gave your
            name as a referee. It takes about five minutes.
          </p>
          <p className="ref-private">
            <ShieldCheck size={16} aria-hidden="true" /> Your answers go only to the people handling this application.
          </p>
        </section>
        <Flash error={param(query.error)} />

        <form className="ref-form" action={submitReference}>
          <input type="hidden" name="token" value={token} />
          {sections.map(({ group, questions }, index) => (
            <fieldset key={group} className={`ref-card ref-section is-${group}`}>
              <legend><span className="ref-step">{index + 1}</span>{referenceGroupLabels[group].title}</legend>
              {referenceGroupLabels[group].intro && <p className="ref-note">{referenceGroupLabels[group].intro}</p>}
              {questions.map((q) => {
                const id = `q-${q.key}`;
                if (q.kind === 'rating' || q.kind === 'yesno') {
                  const options = q.kind === 'rating' ? RATINGS.map((r) => ({ value: r, label: r })) : [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }];
                  return (
                    <div key={q.key} className={`ref-q ${q.kind === 'rating' ? 'is-rating' : 'is-yesno'}`} role="radiogroup" aria-labelledby={id}>
                      <p id={id} className="ref-label">{q.label}{q.required ? '' : ' (optional)'}</p>
                      <div className="ref-pills">
                        {options.map((option) => (
                          <label key={option.value}>
                            <input type="radio" name={q.key} value={option.value} required={q.required} />
                            <span>{option.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={q.key} className="ref-q">
                    <label htmlFor={id} className="ref-label">{q.label}{q.required ? '' : ' (optional)'}</label>
                    {q.hint && <p className="ref-hint">{q.hint}</p>}
                    {q.kind === 'long'
                      ? <textarea id={id} name={q.key} required={q.required} maxLength={3000} rows={3} />
                      : <input id={id} name={q.key} required={q.required} maxLength={200} />}
                  </div>
                );
              })}
            </fieldset>
          ))}
          <button className="button primary ref-submit" type="submit">Send reference</button>
          <p className="ref-foot">This link works once. After you send it, your reference can’t be changed from here.</p>
        </form>
      </main>
    </div>
  );
}
