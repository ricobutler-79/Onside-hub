import { Gate } from '@/components/gate';
import { param, type PageProps } from '@/components/ui';

export const metadata = { title: 'Reference' };

export default async function ReferenceDonePage({ searchParams }: PageProps<object>) {
  const thanks = param((await searchParams).status) === 'thanks';
  return (
    <Gate>
      <h1>{thanks ? 'Thank you' : 'This link isn’t available'}</h1>
      <p>
        {thanks
          ? 'Your reference has been received. You can close this page.'
          : 'It may have expired or already been used. Please contact the organisation that asked for the reference.'}
      </p>
    </Gate>
  );
}
