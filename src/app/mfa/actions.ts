'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { backWith, fields, parseForm } from '@/lib/actions';
import { safeNext } from '@/lib/safe-next';

const code = z.string().regex(/^\d{6}$/, 'enter the 6-digit code');

/** Confirms a newly added authenticator app. */
export async function confirmSetup(form: FormData) {
  const input = parseForm(z.object({ factorId: fields.uuid, code, next: z.string().optional() }), form);
  if (typeof input === 'string') backWith('/mfa/setup', 'error', input);

  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: input.factorId,
    code: input.code,
  });
  if (error) backWith('/mfa/setup', 'error', 'That code didn’t match. Scan the new code and try again.');
  redirect(safeNext(input.next));
}

/** Second step of signing in. */
export async function verifySignIn(form: FormData) {
  const input = parseForm(z.object({ code, next: z.string().optional() }), form);
  const next = safeNext(form.get('next'));
  const vault = form.get('reason') === 'vault';
  const retry = `/mfa/verify?${vault ? 'reason=vault&' : ''}next=${encodeURIComponent(next)}`;
  if (typeof input === 'string') backWith(retry, 'error', input);

  const supabase = await createClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp[0];
  if (!factor) redirect('/mfa/setup');

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: input.code });
  if (error) backWith(retry, 'error', 'That code didn’t match. Codes change every 30 seconds.');
  redirect(next);
}
