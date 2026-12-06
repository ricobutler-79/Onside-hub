'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { backWith, fields, parseForm } from '@/lib/actions';
import { safeNext } from '@/lib/safe-next';
import { env } from '@/lib/env';

const signInSchema = z.object({
  email: fields.email,
  password: z.string().min(1).max(200),
  next: z.string().optional(),
});

export async function signIn(form: FormData) {
  const input = parseForm(signInSchema, form);
  if (typeof input === 'string') backWith('/sign-in', 'error', input);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });
  // One message for every failure, so the form doesn't reveal which emails exist.
  if (error) backWith('/sign-in', 'error', 'Email or password not recognised.');

  redirect(`/mfa/verify?next=${encodeURIComponent(safeNext(input.next))}`);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/sign-in');
}

export async function requestPasswordReset(form: FormData) {
  const input = parseForm(z.object({ email: fields.email }), form);
  if (typeof input === 'string') backWith('/forgot-password', 'error', input);

  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(input.email, {
    redirectTo: `${env.siteUrl}/auth/confirm`,
  });
  // Same answer whether or not the account exists.
  backWith('/forgot-password', 'notice', 'If that email has an account, a reset link is on its way.');
}
