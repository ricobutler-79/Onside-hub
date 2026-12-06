import 'server-only';
import { redirect } from 'next/navigation';
import { z } from 'zod';

/**
 * Turn a database error into something safe to show. Messages raised by our own
 * rules (supabase/migrations) are written for users and are shown as-is;
 * anything else becomes a generic message so internals never leak.
 */
export function friendlyError(error: { code?: string; message: string } | null | undefined) {
  if (!error) return 'Something went wrong. Please try again.';
  if (error.code === 'P0001') return error.message; // raised by our rules
  if (error.code === '42501') {
    return error.message.includes('row-level security')
      ? 'You don’t have permission to do that.'
      : error.message;
  }
  if (error.code === '23505') return 'That already exists.';
  if (error.code === '23514' || error.code === '22P02') return 'Some details aren’t valid. Please check and try again.';
  console.error('Unexpected database error', error.code, error.message);
  return 'Something went wrong. Please try again.';
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;
const ID = /^[0-9a-f-]{36}$/i;

/**
 * Build a same-site path from untrusted form values, for redirecting back after
 * an action. Anything that isn't a valid club slug or id is dropped, so a forged
 * value like "/evil.example" can never become a redirect to another site.
 */
export function pathFrom(form: FormData, build: (club: string, id: (key: string) => string) => string): string {
  const club = String(form.get('club') ?? '');
  if (!SLUG.test(club)) return '/';
  const id = (key: string) => {
    const value = String(form.get(key) ?? '');
    return ID.test(value) ? value : '';
  };
  return build(club, id);
}

/** Redirect back to a page with a message banner (read by <Flash />). */
export function backWith(path: string, kind: 'notice' | 'error', message: string): never {
  const separator = path.includes('?') ? '&' : '?';
  redirect(`${path}${separator}${kind}=${encodeURIComponent(message.slice(0, 300))}`);
}

const UNTRIMMED = new Set(['password', 'confirm']);

/**
 * Validate form fields. Text is trimmed (except passwords) and empty strings
 * become undefined, so optional fields work naturally.
 */
export function parseForm<T extends z.ZodType>(schema: T, form: FormData): z.infer<T> | string {
  const values: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value !== 'string') values[key] = value;
    else if (UNTRIMMED.has(key)) values[key] = value === '' ? undefined : value;
    else values[key] = value.trim() === '' ? undefined : value.trim();
  }
  const result = schema.safeParse(values);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue?.path.join('.') || 'form';
  return `Check “${field.replace(/_/g, ' ')}”: ${issue?.message ?? 'invalid value'}`;
}

// Shared field rules.
export const fields = {
  uuid: z.uuid(),
  slug: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/, 'lowercase letters, numbers and dashes'),
  date: z.iso.date(),
  email: z.email().max(254),
  name: z.string().min(1).max(80),
  shortText: z.string().max(200),
  longText: z.string().max(4000),
};
