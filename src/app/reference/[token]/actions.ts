'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { backWith } from '@/lib/actions';
import { referenceQuestions } from '@/lib/reference-questions';

/** A referee (no account) submits their reference. The token is the only key. */
export async function submitReference(form: FormData) {
  const token = String(form.get('token') ?? '');
  if (!/^[0-9a-f]{64}$/.test(token)) redirect('/reference/done?status=invalid');
  const back = `/reference/${token}`;

  const answers: Record<string, string> = {};
  for (const question of referenceQuestions) {
    const raw = form.get(question.key);
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      if (question.required) backWith(back, 'error', `Please answer: ${question.label}`);
      continue;
    }
    if (question.kind === 'yesno' && value !== 'yes' && value !== 'no') {
      backWith(back, 'error', `Please answer yes or no: ${question.label}`);
    }
    answers[question.key] = value.slice(0, question.kind === 'long' ? 3000 : 200);
  }
  if (answers.safeguarding_concerns === 'yes' && !answers.safeguarding_details) {
    backWith(back, 'error', 'Please give details of the concerns you’re aware of.');
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('submit_reference', { p_token: token, p_response: answers });
  if (error) backWith(back, 'error', 'We couldn’t save your reference. Please try again.');
  redirect(`/reference/done?status=${data ? 'thanks' : 'invalid'}`);
}
