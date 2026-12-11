'use server';

// Rota: the owner and members with operations access. The database checks
// who can be rostered, stops double-booking, and protects shifts that payroll
// has already dealt with.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireOperations } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { sendStaffChangeNotice, sendStaffChangeSample } from '@/lib/staff-change-notice';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use a time like 07:30');
const week = (form: FormData) => {
  const value = String(form.get('week') ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `?week=${value}` : '';
};
/** Back to the week, day and filters the form was sent from. */
const rotaPath = (form: FormData) => pathFrom(form, (club) => {
  const value = (name: string, pattern: RegExp) => {
    const v = String(form.get(name) ?? '');
    return pattern.test(v) ? `${name}=${v}` : '';
  };
  const query = [
    week(form).slice(1),
    value('day', /^\d{4}-\d{2}-\d{2}$/),
    value('view', /^(session|week)$/),
    value('kind', /^(wraparound|schools)$/),
    value('site', /^[0-9a-f-]{36}$/i),
    value('band', /^[a-z_]{3,12}$/),
  ].filter(Boolean).join('&');
  return `/${club}/rota${query ? `?${query}` : ''}`;
});
/** After a swap, the rota asks whether to email the school: the address carries which shift. */
const askToNotify = (back: string, shiftId: string) => `${back}${back.includes('?') ? '&' : '?'}notify=${shiftId}`;
const sessionsPath = (form: FormData) => pathFrom(form, (club) => `/${club}/rota/sessions`);
const schoolsPath = (form: FormData) => pathFrom(form, (club) => `/${club}/rota/schools`);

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
      repeat_until: fields.date.optional(),
      provider: z.string().trim().max(80).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  if (input.ends_at <= input.starts_at) backWith(back, 'error', 'The shift must end after it starts.');
  if (input.provider && input.person_id) backWith(back, 'error', 'Choose a member of staff or an outside provider, not both.');
  // One shift, or the same shift every week up to a date (at most a year). All added together or not at all.
  const dates = [input.shift_date];
  if (input.repeat_until) {
    if (input.repeat_until < input.shift_date) backWith(back, 'error', 'The repeat-until date is before the shift.');
    for (let i = 1; i <= 53; i += 1) {
      const next = new Date(`${input.shift_date}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + i * 7);
      const day = next.toISOString().slice(0, 10);
      if (day > input.repeat_until) break;
      dates.push(day);
    }
  }
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('shifts').insert(dates.map((shift_date) => ({
    org_id: club.id, site_id: input.site_id, shift_date, starts_at: input.starts_at,
    ends_at: input.ends_at, label: input.label, person_id: input.person_id ?? null, break_minutes: input.break_minutes,
    ...(input.provider ? { provider: input.provider, provider_confirmed: true } : {}),
  })));
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', dates.length === 1 ? 'Shift added.' : `${dates.length} weekly shifts added.`);
}

export async function assignShift(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(z.object({ club: fields.slug, shift_id: fields.uuid, person_id: fields.uuid.optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { data: before } = await supabase.from('shifts').select('person_id').eq('id', input.shift_id).eq('org_id', club.id).maybeSingle();
  const { error } = await supabase.from('shifts').update({ person_id: input.person_id ?? null })
    .eq('id', input.shift_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ""));
  const swapped = Boolean(input.person_id) && before?.person_id !== input.person_id;
  backWith(swapped ? askToNotify(back, input.shift_id) : back, 'notice', input.person_id ? 'Shift covered.' : 'Shift is now open.');
}

export async function cancelShift(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(z.object({ club: fields.slug, shift_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('shifts').update({ status: 'cancelled' }).eq('id', input.shift_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ""));
  backWith(back, 'notice', 'Shift cancelled. It won’t be paid.');
}

/**
 * Change who, when or what a shift is, or remove it: for just that session, or for it and
 * every later one in the same weekly series. The database works out the series, stops
 * double-booking (naming the day that clashes) and leaves alone anything payroll has dealt with.
 */
export async function changeShift(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      shift_id: fields.uuid,
      scope: z.enum(['one', 'future']),
      intent: z.enum(['save', 'remove', 'open']),
      person_id: fields.uuid.optional(),
      starts_at: time,
      ends_at: time,
      label: z.string().min(1).max(80),
      note: z.string().max(500).optional(),
      move: z.literal('yes').optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireOperations(input.club);
  const { data: before } = await supabase.from('shifts').select('person_id').eq('id', input.shift_id).maybeSingle();

  // "Move them here if they're already booked": free their clashing shift(s), then make the change.
  if (input.move && input.intent === 'save' && input.person_id) {
    const { data: moved, error: moveError } = await supabase.rpc('move_shift', {
      p_shift: input.shift_id, p_scope: input.scope, p_person: input.person_id,
      p_starts: input.starts_at, p_ends: input.ends_at, p_label: input.label, p_note: input.note ?? '',
    });
    if (moveError) backWith(back, 'error', friendlyError(moveError));
    revalidatePath(back.replace(/\?.*$/, ''));
    const row = (Array.isArray(moved) ? moved[0] : moved) as { changed?: number; freed?: number } | null;
    const changed = Number(row?.changed ?? 0);
    const freed = Number(row?.freed ?? 0);
    const swappedIn = before?.person_id !== input.person_id;
    backWith(swappedIn ? askToNotify(back, input.shift_id) : back, 'notice',
      `${changed} session${changed === 1 ? '' : 's'} updated.${freed ? ` Their other ${freed === 1 ? 'shift' : `${freed} shifts`} at that time now need${freed === 1 ? 's' : ''} cover.` : ''}`);
  }

  const { data, error } = await supabase.rpc('change_shift', {
    p_shift: input.shift_id, p_scope: input.scope, p_cancel: input.intent === 'remove',
    p_person: input.intent === 'open' ? null : input.person_id ?? null, p_starts: input.starts_at, p_ends: input.ends_at, p_label: input.label, p_note: input.note ?? '',
  });
  if (error) {
    const text = friendlyError(error);
    // Reopen the same shift, so the switch can be turned on straight away.
    const again = `${back}${back.includes('?') ? '&' : '?'}edit=${input.shift_id}`;
    backWith(/already has a shift at that time/i.test(text) ? again : back, 'error', /already has a shift at that time/i.test(text)
      ? `${text}. To move them anyway, turn on “Move them here if they’re already booked”: their other shift will need cover.`
      : text);
  }
  revalidatePath(back.replace(/\?.*$/, ''));
  const count = Number(data ?? 0);
  const many = `${count} session${count === 1 ? '' : 's'}`;
  // A different member of staff on the session: ask whether to email the school.
  const swapped = input.intent === 'save' && Boolean(input.person_id) && before?.person_id !== input.person_id;
  const removedPerson = input.intent === 'remove' && Boolean(before?.person_id);
  backWith(swapped ? askToNotify(back, input.shift_id) : back, 'notice', input.intent === 'remove'
    ? removedPerson ? `Taken off ${many}. No cover needed, so ${count === 1 ? 'it isn’t' : 'they aren’t'} flagged or paid.` : `${many} removed from the rota.`
    : input.intent === 'open' ? `${many} now need${count === 1 ? 's' : ''} cover.` : `${many} updated.`);
}

/**
 * "Do you want to email the school?" — yes. Sends the site's contact the new person's name, DBS
 * number, DBS issue date and that the check is verified (src/lib/staff-change-notice.ts). The
 * database decides whether this person may send it and whether the DBS is verified.
 */
export async function notifySchool(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(z.object({ club: fields.slug, shift_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { result, notice } = await sendStaffChangeNotice(supabase, club, input.shift_id);
  if (result === 'sent' && notice) backWith(back, 'notice', `Emailed ${notice.site_name} about ${notice.person_name}.`);
  backWith(back, 'error', result === 'no-contact' ? 'No school email is saved for this site. HR can add one under Rota, Schools.'
    : result === 'dbs-not-verified' ? 'Their DBS isn’t verified on their record, so the school wasn’t emailed.'
    : result === 'no-shift' ? 'That shift has nobody on it now, so nothing was sent.'
    : 'The email couldn’t be sent. Please try again, or let the school know another way.');
}

/**
 * "Do you want to email the school?" — yes, when no address is saved yet: HR or the owner adds the
 * school's address (saved for next time, as on Rota, Schools) and the email goes straight away.
 */
export async function saveContactAndNotify(form: FormData) {
  const back = rotaPath(form);
  const input = parseForm(z.object({
    club: fields.slug, shift_id: fields.uuid, site_id: fields.uuid,
    staff_contact_name: z.string().max(120).optional(), staff_contact_email: fields.email,
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club, role } = await requireOperations(input.club);
  if (!HR_ROLES.includes(role)) backWith(back, 'error', 'Only HR or the owner can add a school’s email address.');
  const { error } = await supabase.from('sites')
    .update({ staff_contact_name: input.staff_contact_name ?? null, staff_contact_email: input.staff_contact_email.toLowerCase() })
    .eq('id', input.site_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  const { result, notice } = await sendStaffChangeNotice(supabase, club, input.shift_id);
  if (result === 'sent' && notice) backWith(back, 'notice', `Saved the school’s address and emailed ${notice.site_name} about ${notice.person_name}.`);
  backWith(back, 'error', result === 'dbs-not-verified' ? 'Address saved. Their DBS isn’t verified on their record, so the school wasn’t emailed.'
    : 'Address saved, but the email couldn’t be sent. Please try again from the rota, or let the school know another way.');
}

/**
 * Match a name on the rota that isn't a staff record to a member of staff. The database puts
 * them on every shift with that name, leaving any that would double-book them as they are.
 */
/** Rota schools: who at a site is emailed when the member of staff changes. HR and the owner only. */
export async function saveStaffContact(form: FormData) {
  const back = schoolsPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      site_id: fields.uuid,
      staff_contact_name: z.string().max(120).optional(),
      staff_contact_email: fields.email.optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club, role } = await requireOperations(input.club);
  // The database refuses anyone else too (app.guard_site_contact).
  if (!HR_ROLES.includes(role)) backWith(back, 'error', 'Only HR or the owner can set who is emailed about staff changes.');
  const { error } = await supabase.from('sites')
    .update({ staff_contact_name: input.staff_contact_name ?? null, staff_contact_email: input.staff_contact_email?.toLowerCase() ?? null })
    .eq('id', input.site_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.staff_contact_email ? 'School staff change email saved.' : 'School staff change email removed.');
}

/** Rota schools: email the person asking a test of the school email, with made-up details only. */
export async function sendStaffChangeTest(form: FormData) {
  const back = schoolsPath(form);
  const input = parseForm(z.object({ club: fields.slug }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { club, role, email } = await requireOperations(input.club);
  if (!HR_ROLES.includes(role)) backWith(back, 'error', 'Only HR or the owner can send the test email.');
  if (!email) backWith(back, 'error', 'There’s no email address on your sign-in to send it to.');
  const sent = await sendStaffChangeSample(club, email);
  backWith(back, sent ? 'notice' : 'error', sent ? 'Test email sent to you. The details in it are made up.' : 'The test email couldn’t be sent. Please try again.');
}

export async function linkName(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/rota?tab=link`);
  const input = parseForm(z.object({ club: fields.slug, name: z.string().min(1).max(80), person_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { data, error } = await supabase.rpc('link_rota_name', { p_org: club.id, p_name: input.name, p_person: input.person_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(`/${club.slug}/rota`);
  const result = (Array.isArray(data) ? data[0] : data) as { linked?: number; skipped?: number } | null;
  const linked = Number(result?.linked ?? 0);
  const skipped = Number(result?.skipped ?? 0);
  // Anything that would double-book them goes to the Double-booked tab to be sorted out.
  if (skipped) {
    backWith(`/${club.slug}/rota?tab=clashes`, 'error', `${linked} shift${linked === 1 ? '' : 's'} linked. ${skipped} ${skipped === 1 ? 'was' : 'were'} not, because they already have a shift at that time: choose which one is right below.`);
  }
  backWith(back, 'notice', `${linked} shift${linked === 1 ? '' : 's'} linked.`);
}

/** Say that a name on the rota is an outside provider, so it stops being listed for review. */
export async function confirmProvider(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/rota?tab=link`);
  const input = parseForm(z.object({ club: fields.slug, name: z.string().min(1).max(80) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('shifts').update({ provider_confirmed: true })
    .eq('org_id', club.id).eq('provider', input.name).is('person_id', null).eq('status', 'planned');
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(`/${club.slug}/rota`);
  backWith(back, 'notice', `${input.name} is marked as an outside provider.`);
}

// ------------------------------------------------------------- new term --

const termPath = (form: FormData) => pathFrom(form, (club) => `/${club}/rota/term`);

/**
 * Copy one week of the rota across a range of dates as a draft. The database does the
 * copying: it skips closures and holidays, leaves alone any site that already has shifts
 * on a day, and leaves a shift open when its person has left or is already busy.
 */
export async function copyWeek(form: FormData) {
  const back = termPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, source: fields.date, from: fields.date, to: fields.date, site_id: fields.uuid.optional() }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { data, error } = await supabase.rpc('copy_rota_week', {
    p_org: club.id, p_source: input.source, p_from: input.from, p_to: input.to, p_site: input.site_id ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  const count = Number(data ?? 0);
  backWith(back, 'notice', count
    ? `${count} draft shift${count === 1 ? '' : 's'} made. Check them, then publish.`
    : 'Nothing new: those dates are already on the rota, or closed.');
}

/** Publish or discard the draft shifts between two dates. */
export async function decideDraft(form: FormData) {
  const back = termPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, from: fields.date, to: fields.date, intent: z.enum(['publish', 'discard']) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { data, error } = await supabase.rpc(input.intent === 'publish' ? 'publish_rota' : 'discard_draft_rota', {
    p_org: club.id, p_from: input.from, p_to: input.to, p_site: null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(`/${club.slug}/rota`, 'layout');
  const count = Number(data ?? 0);
  const many = `${count} shift${count === 1 ? '' : 's'}`;
  backWith(back, 'notice', input.intent === 'publish' ? `${many} published. Staff can see them now.` : `${many} discarded.`);
}

/**
 * Sort out a double-booking from the imported rota: the person is either where they're already
 * linked ("there"), or at the session their name was typed on ("here"). The session they're not at
 * either needs cover or is deleted. The database still refuses anything payroll has dealt with.
 */
export async function resolveClash(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/rota?tab=clashes`);
  const input = parseForm(z.object({
    club: fields.slug, named_id: fields.uuid, existing_id: fields.uuid, person_id: fields.uuid,
    keep: z.enum(['there', 'here']), other: z.enum(['cover', 'delete']),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);

  // The linked shift must really be this person's, and the named one still unlinked.
  const { data: rows } = await supabase.from('shifts').select('id, person_id, provider, status')
    .eq('org_id', club.id).in('id', [input.named_id, input.existing_id]);
  const list = (rows ?? []) as { id: string; person_id: string | null; provider: string | null; status: string }[];
  const named = list.find((r) => r.id === input.named_id);
  const existing = list.find((r) => r.id === input.existing_id);
  if (!named || !existing || named.person_id || existing.person_id !== input.person_id || named.status !== 'planned') {
    backWith(back, 'error', 'This double-booking has already been sorted out, or the rota changed. Check the rota.');
  }

  const drop = input.other === 'delete' ? { status: 'cancelled' } : null;
  if (input.keep === 'there') {
    const { error } = await supabase.from('shifts')
      .update(drop ?? { provider: null, provider_confirmed: false })
      .eq('id', input.named_id).eq('org_id', club.id);
    if (error) backWith(back, 'error', friendlyError(error));
  } else {
    // Free them from the other session first, then put them on this one.
    const { error } = await supabase.from('shifts').update(drop ?? { person_id: null })
      .eq('id', input.existing_id).eq('org_id', club.id);
    if (error) backWith(back, 'error', friendlyError(error));
    const { error: moveError } = await supabase.from('shifts')
      .update({ person_id: input.person_id, provider: null, provider_confirmed: false })
      .eq('id', input.named_id).eq('org_id', club.id);
    if (moveError) backWith(back, 'error', friendlyError(moveError));
  }
  revalidatePath(`/${club.slug}/rota`);
  backWith(back, 'notice', input.other === 'delete' ? 'Sorted: the other session was deleted.' : 'Sorted: the other session now needs cover.');
}
