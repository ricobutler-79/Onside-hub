'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { backWith, parseForm } from '@/lib/actions';

const passwordSchema = z
  .object({
    password: z
      .string()
      .min(12, 'use at least 12 characters')
      .max(200)
      .regex(/[a-z]/, 'include a lower-case letter')
      .regex(/[A-Z]/, 'include a capital letter')
      .regex(/[0-9]/, 'include a number'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { message: 'the passwords don’t match', path: ['confirm'] });

export async function setPassword(form: FormData) {
  const input = parseForm(passwordSchema, form);
  if (typeof input === 'string') backWith('/account/password', 'error', input);

  const supabase = await createClient();
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!aal || (aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2')) redirect('/sign-in');

  const { error } = await supabase.auth.updateUser({ password: input.password });
  if (error) backWith('/account/password', 'error', error.message);
  redirect('/');
}
