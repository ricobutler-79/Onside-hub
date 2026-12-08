'use client';

import { useFormStatus } from 'react-dom';

/**
 * A submit button that shows it has been pressed: while its form is being sent it is disabled
 * and reads "Working…", so nobody presses twice or wonders if anything happened.
 */
export function SubmitButton({
  className,
  pendingText = 'Working…',
  children,
  title,
}: {
  className?: string;
  pendingText?: string;
  children: React.ReactNode;
  title?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending || undefined} title={title}>
      {pending ? pendingText : children}
    </button>
  );
}
