'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { backWith, fields, parseForm } from '@/lib/actions';
import { safeNext } from '@/lib/safe-next';
import { env } from '@/lib/env';
import { CODE_EMAIL_COOKIE, sendTeamCode } from '@/lib/team-login';
import { sendApplicantLink } from '@/lib/applicant-login';

const signInSchema = z.object({
  email: fields.email,
  password: z.string().min(1).max(200),
  next: z.string().optional(),
});

export async function signIn(form: FormData) {
  const input = parseForm(signInSchema, form);
  if (typeof input === 'string') backWith('/sign-in?as=hr', 'error', input);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });
  // One message for every failure, so the form doesn't reveal which emails exist.
  if (error) backWith('/sign-in?as=hr', 'error', 'Email or password not recognised.');

  redirect(`/mfa/verify?next=${encodeURIComponent(safeNext(input.next))}`);
}

/**
 * Staff sign in from one email box: a code or a sign-in button, whichever they use. The answer is the same
 * whether or not a code was sent, so the page never reveals who has an account or what role.
 */
export async function requestCode(form: FormData) {
  const input = parseForm(z.object({ email: fields.email, next: z.string().optional() }), form);
  if (typeof input === 'string') backWith('/sign-in?as=staff', 'error', 'Enter a valid email address.');

  const email = input.email.toLowerCase();
  // Team members with the staff role get a code; staff and candidates who use the Onside portal
  // get a sign-in button instead. Each sends nothing to the other group, and owner, HR and
  // recruiter addresses get neither. The next page is the same whatever was sent.
  await Promise.allSettled([sendTeamCode(email), sendApplicantLink(email)]);
  const jar = await cookies();
  jar.set(CODE_EMAIL_COOKIE, email, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/sign-in', maxAge: 15 * 60,
  });
  redirect(`/sign-in/code?next=${encodeURIComponent(safeNext(input.next))}`);
}

const codeSchema = z.object({
  code: z.string().regex(/^\d{6,8}$/, 'enter the code from the email, numbers only'),
  next: z.string().optional(),
});

export async function verifyCode(form: FormData) {
  const next = safeNext(form.get('next'));
  const back = `/sign-in/code?next=${encodeURIComponent(next)}`;
  const input = parseForm(codeSchema, form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const jar = await cookies();
  const email = jar.get(CODE_EMAIL_COOKIE)?.value;
  if (!email) backWith('/sign-in?as=staff', 'error', 'That took a little too long. Enter your email again for a new code.');

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token: input.code, type: 'email' });
  if (error) backWith(back, 'error', 'That code isn’t right or has expired. Check the latest email, or ask for a new code.');

  jar.delete({ name: CODE_EMAIL_COOKIE, path: '/sign-in' });
  redirect(next);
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
