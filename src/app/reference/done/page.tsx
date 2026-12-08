import { CircleCheck } from 'lucide-react';
import { param, type PageProps } from '@/components/ui';

export const metadata = { title: 'Reference' };

export default async function ReferenceDonePage({ searchParams }: PageProps<object>) {
  const thanks = param((await searchParams).status) === 'thanks';
  return (
    <div className="refpage">
      <header className="refpage-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/onside-coaching-reverse.png" alt="Onside Coaching" width={2048} height={884} />
      </header>
      <main className="refpage-main">
        <section className={`ref-card ref-done ${thanks ? 'is-thanks' : ''}`}>
          {thanks && <CircleCheck size={40} aria-hidden="true" />}
          <h1>{thanks ? 'Thank you' : 'This link isn’t available'}</h1>
          <p>
            {thanks
              ? 'Your reference has been received and passed to the team. You can close this page.'
              : 'It may have expired or already been used. Please contact the organisation that asked for the reference.'}
          </p>
        </section>
      </main>
    </div>
  );
}
