/**
 * Only allow redirects to paths on this site. Stops "open redirect" tricks such
 * as ?next=https://evil.example or ?next=//evil.example.
 */
export function safeNext(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  return value;
}
