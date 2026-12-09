'use client';

import { Check } from 'lucide-react';
import { useFormStatus } from 'react-dom';

/**
 * A one-tap button that answers straight away. The moment its form is sent it marks itself
 * (`is-saving`, with where the step is heading in `data-to`), and the stylesheet uses that to show
 * the row in its new state at once, without waiting for the server. Presentation only: the page
 * still comes back from the server with the real answer.
 */
export function QuickButton({ className, to, children }: { className: string; to: 'done' | 'todo'; children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={pending ? `${className} is-saving` : className} data-to={to} aria-busy={pending || undefined}>
      {pending && to === 'done' && <Check size={14} aria-hidden="true" />}
      {children}
    </button>
  );
}
