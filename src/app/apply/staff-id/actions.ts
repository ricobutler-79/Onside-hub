'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { backWith, parseForm } from '@/lib/actions';
import { requireApplicant } from '@/lib/auth';

const PAGE = '/apply/staff-id';

/** A school contact looks a staff member up by DBS number and surname. Both must match. */
export async function findStaff(form: FormData) {
  const input = parseForm(z.object({ dbs: z.string().min(1).max(40), surname: z.string().min(1).max(80) }), form);
  if (typeof input === 'string') backWith(PAGE, 'error', 'Enter the DBS certificate number and the surname.');

  const { supabase } = await requireApplicant();
  const { data, error } = await supabase.rpc('school_find_staff', { p_dbs: input.dbs, p_surname: input.surname });
  if (error) {
    backWith(PAGE, 'error', error.message.includes('Too many attempts')
      ? 'Too many attempts. Please try again in an hour, or contact Onside.'
      : 'Staff look-up is only available to school contacts.');
  }
  if (!data) backWith(PAGE, 'error', 'No match. Check the 12-digit DBS number and the surname, or contact Onside.');
  redirect(`${PAGE}?id=${data as string}`);
}
