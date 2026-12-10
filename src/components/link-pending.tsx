'use client';

import { useLinkStatus } from 'next/link';

/**
 * Put inside a <Link>. Shows the red loading bar the moment the link is tapped and until the page arrives,
 * so tabs that reload the same page answer straight away (loading.tsx doesn't show for those).
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="page-loading-bar" aria-hidden="true" /> : null;
}
