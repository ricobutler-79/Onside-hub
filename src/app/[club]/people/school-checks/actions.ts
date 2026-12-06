'use server';

// OnsideID school passcodes. HR managers and owners only; the database
// functions check again. A passcode is returned once and never stored in
// readable form, so it goes back to the page in the action's state, never in
// the address bar.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';

export type PasscodeState = { error?: string; school?: string; passcode?: string };

const pagePath = (club: string) => `/${club}/people/school-checks`;

export async function addSchool(_prev: PasscodeState, form: FormData): Promise<PasscodeState> {
  const input = parseForm(z.object({ club: fields.slug, name: z.string().min(2).max(120) }), form);
  if (typeof input === 'string') return { error: 'Enter the school’s name.' };

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data, error } = await supabase.rpc('add_id_check_school', { p_org: club.id, p_name: input.name });
  if (error || typeof data !== 'string') return { error: friendlyError(error) };

  revalidatePath(pagePath(club.slug));
  return { school: input.name, passcode: data };
}

export async function resetPasscode(_prev: PasscodeState, form: FormData): Promise<PasscodeState> {
  const input = parseForm(z.object({ club: fields.slug, school_id: fields.uuid }), form);
  if (typeof input === 'string') return { error: input };

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data: school } = await supabase
    .from('id_check_schools').select('id, name').eq('org_id', club.id).eq('id', input.school_id).maybeSingle();
  if (!school) return { error: 'School not found.' };

  const { data, error } = await supabase.rpc('reset_id_check_passcode', { p_school: school.id });
  if (error || typeof data !== 'string') return { error: friendlyError(error) };

  revalidatePath(pagePath(club.slug));
  return { school: school.name as string, passcode: data };
}

export async function setSchoolEnabled(form: FormData) {
  const input = parseForm(
    z.object({ club: fields.slug, school_id: fields.uuid, enabled: z.enum(['yes', 'no']) }),
    form,
  );
  const back = pathFrom(form, (club) => pagePath(club));
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data: school } = await supabase
    .from('id_check_schools').select('id').eq('org_id', club.id).eq('id', input.school_id).maybeSingle();
  if (!school) backWith(back, 'error', 'School not found.');

  const { error } = await supabase.rpc('set_id_check_school_enabled', {
    p_school: input.school_id,
    p_enabled: input.enabled === 'yes',
  });
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back);
  backWith(back, 'notice', input.enabled === 'yes' ? 'School switched back on.' : 'School switched off. Its passcode no longer works.');
}
