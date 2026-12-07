'use client';

import { useEffect, useRef } from 'react';

/**
 * A month picker that submits its form as soon as a month is chosen.
 * Listens for the native `change` event (fired when the picker closes), not React's onChange,
 * which fires on every scroll of the iOS wheel.
 */
export function AutoSubmitMonth({ id, name, defaultValue, label }: { id: string; name: string; defaultValue?: string; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const go = () => { if (input.value) input.form?.requestSubmit(); };
    input.addEventListener('change', go);
    return () => input.removeEventListener('change', go);
  }, []);
  return <input ref={ref} id={id} name={name} type="month" defaultValue={defaultValue} aria-label={label} required />;
}
