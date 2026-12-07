'use server';

import { z } from 'zod';
import { backWith, fields, parseForm } from '@/lib/actions';
import { sendApplicantLink } from '@/lib/applicant-login';

/**
 * Email a one-time sign-in link to a school contact. Links only go to logins that already
 * exist (a contact Onside has added), and never to team members. The message is the same
 * whoever asks, so the page doesn't reveal which schools or people are on the hub.
 */
export async function requestSchoolLink(form: FormData) {
  const input = parseForm(z.object({ email: fields.email }), form);
  if (typeof input === 'string') backWith('/schools', 'error', 'Enter a valid email address.');
  try {
    await sendApplicantLink(input.email.toLowerCase());
  } catch {
    // Fall through to the same message.
  }
  backWith('/schools', 'notice', 'If Onside holds that email for a school, a sign-in link is on its way.');
}
