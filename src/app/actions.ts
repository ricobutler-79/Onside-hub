'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm } from '@/lib/actions';

export async function createClub(form: FormData) {
  const input = parseForm(z.object({ name: z.string().min(1).max(120), slug: fields.slug }), form);
  if (typeof input === 'string') backWith('/', 'error', input);

  const { supabase } = await requireUser();
  const { error } = await supabase.rpc('create_organisation', { p_name: input.name, p_slug: input.slug });
  if (error) backWith('/', 'error', friendlyError(error));
  redirect(`/${input.slug}`);
}
