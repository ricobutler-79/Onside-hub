'use client';

import { Printer } from 'lucide-react';

/** Opens the browser's print dialog, where "Save as PDF" gives a signed copy. */
export function PrintButton({ label = 'Print or save as PDF' }: { label?: string }) {
  return (
    <button className="button secondary small no-print" type="button" onClick={() => window.print()}>
      <Printer size={14} aria-hidden="true" /> {label}
    </button>
  );
}
