import { SignInWelcome } from '@/components/sign-in-welcome';
import { param, type PageProps } from '@/components/ui';

export const metadata = { title: 'Sign in' };

/** Staff and candidates: the same welcoming sign-in as /sign-in, opening the Onside portal. */
export default async function PortalSignInPage({ searchParams }: PageProps<object>) {
  const query = await searchParams;
  return <SignInWelcome notice={param(query.notice)} error={param(query.error)} />;
}
