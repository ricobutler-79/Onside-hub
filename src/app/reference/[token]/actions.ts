'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { backWith } from '@/lib/actions';
import { readReference } from '@/lib/reference-questions';

/** A referee (no account) submits their reference. The token is the only key. */
export async function submitReference(form: FormData) {
  const token = String(form.get('token') ?? '');
  if (!/^[0-9a-f]{64}$/.test(token)) redirect('/reference/done?status=invalid');
  const back = `/reference/${token}`;

  const answers = readReference((key) => form.get(key));
  if (typeof answers === 'string') backWith(back, 'error', answers);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('submit_reference', { p_token: token, p_response: answers });
  if (error) backWith(back, 'error', 'We couldn’t save your reference. Please try again.');
  redirect(`/reference/done?status=${data ? 'thanks' : 'invalid'}`);
}
