'use server';

// Rota: the owner and members with operations access. The database checks
// who can be rostered, stops double-booking, and protects shifts that payroll
// has already dealt with.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOperations } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use a time like 07:30');
const week = (form: FormData) => {
  const value = String(form.get('week') ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `?week=${value}` : '';
};
const rotaPath = (form: FormData) => pathFrom(form, (club) => `/${club}/rota${week(form)}`);
const sessionsPath = (form: FormData) => pathFrom(form, (club) => `/${club}/rota/sessions`);

// -------------------------------------------------------------- sessions --

export async function addTemplate(form: FormData) {
  const back = sessionsPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      site_id: fields.uuid,
      name: z.string().min(1).max(80),
      weekday: z.coerce.number().int().min(1).max(7),
      starts_at: time,
      ends_at: time,
      staff_needed: z.coerce.number().int().min(1).max(20),
      runs: z.enum(['term_time', 'holidays', 'every_week']),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  if (input.ends_at <= input.starts_at) backWith(back, 'error', 'The session must end after it starts.');
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('session_templates').insert({
    org_id: club.id, site_id: input.site_id, name: input.name, weekday: input.weekday,
    starts_at: input.starts_at, ends_at: input.ends_at, staff_needed: input.staff_needed, runs: input.runs,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Session added.');
}

export async function setTemplateActive(form: FormData) {
  const back = sessionsPath(form);
  const input = parseForm(z.object({ club: fields.slug, template_id: fields.uuid, active: z.enum(['true', 'false']) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('session_templates').update({ is_active: input.active === 'true' })
    .eq('id', input.template_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.active === 'true' ? 'Session switched back on.' : 'Session switched off. Shifts already made are kept.');
}

export async function addRegular(form: FormData) {
  const back = sessionsPath(form);
  const input = parseForm(z.object({ club: fields.slug, template_id: fields.uuid, person_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('session_staff')
    .insert({ org_id: club.id, template_id: input.template_id, person_id: input.person_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Added as a regular. New shifts will put them on this session.');
}

export async function removeRegular(form: FormData) {
  const back = sessionsPath(form);
  const input = parseForm(z.object({ club: fields.slug, template_id: fields.uuid, person_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('session_staff').delete()
    .eq('org_id', club.id).eq('template_id', input.template_id).eq('person_id', input.person_id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Removed from the session.');
}

export async function generateShifts(form: FormData) {
  const back = sessionsPath(form);
  const input = parseForm(z.object({ club: fields.slug, site_id: fields.uuid, from: fields.date, to: fields.date }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireOperations(input.club);
  const { data, error } = await supabase.rpc('generate_shifts', { p_site: input.site_id, p_from: input.from, p_to: input.to });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', data ? `Made ${data} shift${data === 1 ? '' : 's'}.` : 'No new shifts: those dates are already on the rota, or closed.');
}

// ---------------------------------------------------------------- shifts --

export async function addShift(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      site_id: fields.uuid,
      shift_date: fields.date,
      starts_at: time,
      ends_at: time,
      label: z.string().min(1).max(80),
      person_id: fields.uuid.optional(),
      break_minutes: z.coerce.number().int().min(0).max(240).default(0),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  if (input.ends_at <= input.starts_at) backWith(back, 'error', 'The shift must end after it starts.');
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('shifts').insert({
    org_id: club.id, site_id: input.site_id, shift_date: input.shift_date, starts_at: input.starts_at,
    ends_at: input.ends_at, label: input.label, person_id: input.person_id ?? null, break_minutes: input.break_minutes,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Shift added.');
}

export async function assignShift(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(z.object({ club: fields.slug, shift_id: fields.uuid, person_id: fields.uuid.optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('shifts').update({ person_id: input.person_id ?? null })
    .eq('id', input.shift_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.person_id ? 'Shift covered.' : 'Shift is now open.');
}

export async function cancelShift(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(z.object({ club: fields.slug, shift_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('shifts').update({ status: 'cancelled' }).eq('id', input.shift_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Shift cancelled. It won’t be paid.');
}
