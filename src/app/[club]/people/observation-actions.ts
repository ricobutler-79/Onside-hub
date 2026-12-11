'use server';

// Staff observations: planned, filled in and shared by HR managers and the owner only. The database
// enforces the same (staff_observations is HR-only, locked once shared; see its migration).

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { sendObservationNotice } from '@/lib/observation-notice';
import { activityOptions, groupOptions, isContext, ratingsFromForm } from '@/lib/staff-observation';

const listPath = (form: FormData) => pathFrom(form, (club, id) => `/${club}/people/${id('person_id')}/observations`);
const onePath = (form: FormData) =>
  pathFrom(form, (club, id) => `/${club}/people/${id('person_id')}/observations/${id('observation_id')}`);

/** Plan an observation for a current member of staff and ask them for their self-assessment. */
export async function planObservation(form: FormData) {
  const back = listPath(form);
  const input = parseForm(z.object({
    club: fields.slug,
    person_id: fields.uuid,
    context: z.enum(['schools', 'wraparound'], 'choose the type of session'),
    planned_for: fields.date.optional(),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireMember(input.club, HR_ROLES);

  const { data: person } = await supabase.from('people').select('id, first_name, email, status')
    .eq('org_id', club.id).eq('id', input.person_id).maybeSingle();
  const staff = person as { id: string; first_name: string; email: string | null; status: string } | null;
  if (!staff) backWith(back, 'error', 'That person couldn’t be found.');
  if (staff.status !== 'active') backWith(back, 'error', 'Observations are for current staff. Candidates have the practical observation on their application.');

  const { data: row, error } = await supabase.from('staff_observations')
    .insert({ org_id: club.id, person_id: staff.id, context: input.context, planned_for: input.planned_for ?? null })
    .select('id').single();
  if (error || !row) backWith(back, 'error', friendlyError(error));

  const emailed = await sendObservationNotice('planned', staff, club.name);
  revalidatePath(back);
  backWith(`${back}/${(row as { id: string }).id}`, 'notice', emailed
    ? `Observation planned. ${staff.first_name} has been emailed to fill in a self-assessment first.`
    : `Observation planned. ${staff.first_name} couldn’t be emailed, so ask them to open Observations on the Onside portal.`);
}

/** Save the observer's side, and share it with the member of staff when asked to. */
export async function saveStaffObservation(form: FormData) {
  const back = onePath(form);
  const input = parseForm(z.object({
    club: fields.slug,
    person_id: fields.uuid,
    observation_id: fields.uuid,
    intent: z.enum(['save', 'share']),
    observed_on: fields.date.optional(),
    setting: z.string().max(120).optional(),
    year_group: z.string().max(40).optional(),
    activity: z.string().max(40).optional(),
    observer: z.string().max(120).optional(),
    overall: z.enum(['strong', 'on_track', 'support']).optional(),
    went_well: fields.longText.optional(),
    next_steps: fields.longText.optional(),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireMember(input.club, HR_ROLES);

  const { data: current } = await supabase.from('staff_observations').select('id, context, status, people ( first_name, email )')
    .eq('org_id', club.id).eq('person_id', input.person_id).eq('id', input.observation_id).maybeSingle();
  const row = current as unknown as { id: string; context: string; status: string; people: { first_name: string; email: string | null } | null } | null;
  if (!row || !isContext(row.context)) backWith(back, 'error', 'That observation couldn’t be found.');
  if (row.status !== 'planned') backWith(back, 'error', 'This observation has been shared, so it can no longer be changed.');

  const { error } = await supabase.from('staff_observations').update({
    observed_on: input.observed_on ?? null,
    setting: input.setting ?? null,
    year_group: input.year_group && groupOptions[row.context].options.includes(input.year_group) ? input.year_group : null,
    activity: row.context === 'schools' && input.activity && activityOptions.includes(input.activity) ? input.activity : null,
    observer: input.observer ?? null,
    ratings: ratingsFromForm(form, row.context),
    overall: input.overall ?? null,
    went_well: input.went_well ?? null,
    next_steps: input.next_steps ?? null,
  }).eq('org_id', club.id).eq('id', row.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  if (input.intent === 'save') backWith(back, 'notice', 'Saved. Only you and HR can see it until you share it.');

  const { error: shareError } = await supabase.rpc('share_staff_observation', { p_observation: row.id });
  if (shareError) backWith(back, 'error', `Saved, but not shared yet. ${friendlyError(shareError)}`);
  const emailed = row.people ? await sendObservationNotice('shared', row.people, club.name) : false;
  revalidatePath(listPath(form));
  const name = row.people?.first_name ?? 'them';
  backWith(back, 'notice', emailed
    ? `Shared with ${name}, who has been emailed to read it and reply.`
    : `Shared with ${name}. They couldn’t be emailed, so ask them to open Observations on the Onside portal.`);
}

/** Remove a planned observation (one that was never shared). */
export async function removeStaffObservation(form: FormData) {
  const back = listPath(form);
  const input = parseForm(z.object({ club: fields.slug, person_id: fields.uuid, observation_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data, error } = await supabase.from('staff_observations').delete()
    .eq('org_id', club.id).eq('person_id', input.person_id).eq('id', input.observation_id).eq('status', 'planned').select('id');
  if (error) backWith(back, 'error', friendlyError(error));
  if (!data?.length) backWith(back, 'error', 'A shared observation can’t be removed.');
  revalidatePath(back);
  backWith(back, 'notice', 'Planned observation removed.');
}
