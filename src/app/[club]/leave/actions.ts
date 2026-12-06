'use server';

// Annual leave administration (HR managers and owners). The database counts
// days, keeps balances and refuses approvals that would overspend.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';

const leavePath = (form: FormData, tab: string) =>
  pathFrom(form, (club, id) => {
    const year = id('year_id');
    return `/${club}/leave?tab=${tab}${year ? `&year=${year}` : ''}`;
  });

async function hr(form: FormData, back: string, schema: z.ZodObject) {
  const input = parseForm(schema.extend({ club: fields.slug }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const member = await requireMember(input.club as string, HR_ROLES);
  return { ...member, input: input as Record<string, unknown> };
}

function done(back: string, error: { code?: string; message: string } | null, message: string): never {
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.split('?')[0]!);
  backWith(back, 'notice', message);
}

// ------------------------------------------------------------- leave years --

export async function createLeaveYear(form: FormData) {
  const back = leavePath(form, 'settings');
  const { supabase, club, input } = await hr(form, back, z.object({
    starts_on: fields.date,
    full_time_days: z.coerce.number().min(0).max(60),
    full_time_week: z.coerce.number().int().min(1).max(7),
  }));
  // One step: the year, plus everyone's working pattern from last year (allowances pro rata).
  const { data, error } = await supabase.rpc('start_leave_year', {
    p_org: club.id,
    p_starts_on: input.starts_on,
    p_full_time_days: input.full_time_days,
    p_full_time_week: input.full_time_week,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  done(`/${club.slug}/leave?tab=allowances&year=${data as string}`, null,
    'Leave year created, with everyone from last year on the same days. Check allowances, then add shutdown periods and school holidays.');
}

/** Give active staff with no allowance this year the same working days as last year. */
export async function copyAllowances(form: FormData) {
  const back = leavePath(form, 'allowances');
  const { supabase, input } = await hr(form, back, z.object({ year_id: fields.uuid }));
  const { data, error } = await supabase.rpc('copy_leave_allowances', { p_year: input.year_id });
  const count = Number(data ?? 0);
  done(back, error, count === 0 ? 'Nobody to copy: everyone from last year already has an allowance.'
    : `${count} ${count === 1 ? 'person' : 'people'} added with last year’s working days.`);
}

export async function updateLeaveYear(form: FormData) {
  const back = leavePath(form, 'settings');
  const { supabase, club, input } = await hr(form, back, z.object({
    year_id: fields.uuid,
    full_time_days: z.coerce.number().min(0).max(60),
    full_time_week: z.coerce.number().int().min(1).max(7),
  }));
  const { error } = await supabase
    .from('leave_years')
    .update({ full_time_days: input.full_time_days, full_time_week: input.full_time_week })
    .eq('id', input.year_id as string)
    .eq('org_id', club.id);
  done(back, error, 'Saved. Allowances already set up keep their figures; edit them under Staff allowances if needed.');
}

// --------------------------------------------- closures and school holidays --

const rangeSchema = z.object({
  year_id: fields.uuid,
  starts_on: fields.date,
  ends_on: fields.date,
  label: z.string().min(1).max(80),
  charged: z.literal('on').optional(),
});

export async function addDateRange(form: FormData) {
  const kind = form.get('kind') === 'closure' ? 'closure' : 'school';
  const back = leavePath(form, 'settings');
  const { supabase, club, input } = await hr(form, back, rangeSchema);
  const row = {
    org_id: club.id,
    leave_year_id: input.year_id,
    starts_on: input.starts_on,
    ends_on: input.ends_on,
    label: input.label,
  };
  const { error } = kind === 'closure'
    ? await supabase.from('leave_closures').insert({ ...row, charged: input.charged === 'on' })
    : await supabase.from('school_holidays').insert(row);
  done(back, error, kind === 'closure' ? 'Closure added.' : 'School holiday added.');
}

export async function deleteDateRange(form: FormData) {
  const table = form.get('kind') === 'closure' ? 'leave_closures' : 'school_holidays';
  const back = leavePath(form, 'settings');
  const { supabase, club, input } = await hr(form, back, z.object({ year_id: fields.uuid, range_id: fields.uuid }));
  const { error } = await supabase.from(table).delete().eq('id', input.range_id as string).eq('org_id', club.id);
  done(back, error, 'Removed.');
}

// ---------------------------------------------------------- bank holidays --

const govUkSchema = z.record(
  z.string(),
  z.object({ events: z.array(z.object({ title: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })) }),
);

/** Imports bank holidays for the year from GOV.UK (https://www.gov.uk/bank-holidays.json). */
export async function importBankHolidays(form: FormData) {
  const back = leavePath(form, 'settings');
  const { supabase, club, input } = await hr(form, back, z.object({
    year_id: fields.uuid,
    region: z.enum(['england-and-wales', 'scotland', 'northern-ireland']),
  }));

  const { data: year } = await supabase.from('leave_years').select('starts_on, ends_on')
    .eq('id', input.year_id as string).eq('org_id', club.id).maybeSingle();
  if (!year) backWith(back, 'error', 'Leave year not found.');

  let events: { title: string; date: string }[] = [];
  try {
    const response = await fetch('https://www.gov.uk/bank-holidays.json', {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const parsed = govUkSchema.parse(await response.json());
    events = parsed[input.region as string]?.events ?? [];
  } catch {
    backWith(back, 'error', 'GOV.UK couldn’t be reached. Try again, or add the dates by hand.');
  }

  const inYear = events.filter((e) => e.date >= year.starts_on && e.date <= year.ends_on);
  if (!inYear.length) backWith(back, 'error', 'GOV.UK hasn’t published bank holidays for this year yet.');
  const { error } = await supabase.from('bank_holidays').upsert(
    inYear.map((e) => ({ org_id: club.id, day: e.date, label: e.title.slice(0, 80) })),
    { onConflict: 'org_id,day', ignoreDuplicates: true },
  );
  done(back, error, `${inYear.length} bank holidays imported from GOV.UK.`);
}

export async function addBankHoliday(form: FormData) {
  const back = leavePath(form, 'settings');
  const { supabase, club, input } = await hr(form, back, z.object({ day: fields.date, label: z.string().min(1).max(80) }));
  const { error } = await supabase.from('bank_holidays').insert({ org_id: club.id, day: input.day, label: input.label });
  done(back, error, 'Bank holiday added.');
}

export async function deleteBankHoliday(form: FormData) {
  const back = leavePath(form, 'settings');
  const { supabase, club, input } = await hr(form, back, z.object({ day: fields.date }));
  const { error } = await supabase.from('bank_holidays').delete().eq('org_id', club.id).eq('day', input.day as string);
  done(back, error, 'Bank holiday removed.');
}

// ------------------------------------------------------- staff allowances --

export async function saveStaffYear(form: FormData) {
  const back = leavePath(form, 'allowances');
  const { supabase, club, input } = await hr(form, back, z.object({
    year_id: fields.uuid,
    person_id: fields.uuid,
    staff_year_id: fields.uuid.optional(),
    allowance_days: z.coerce.number().min(0).max(60).optional(),
    carried_over: z.coerce.number().min(-30).max(30).optional(),
    term_time_only: z.literal('on').optional(),
  }));
  const workingDays = form.getAll('working_days').map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  if (!workingDays.length) backWith(back, 'error', 'Tick the days they work.');

  const values = {
    working_days: [...new Set(workingDays)].sort(),
    allowance_days: input.allowance_days ?? null, // blank = pro rata, worked out by the database
    carried_over: input.carried_over ?? 0,
    term_time_only: input.term_time_only === 'on',
  };
  const { error } = input.staff_year_id
    ? await supabase.from('staff_leave_years').update(values).eq('id', input.staff_year_id as string).eq('org_id', club.id)
    : await supabase.from('staff_leave_years').insert({
        ...values,
        org_id: club.id,
        person_id: input.person_id,
        leave_year_id: input.year_id,
      });
  done(back, error, 'Allowance saved.');
}

// ---------------------------------------------------------------- requests --

export async function decideLeave(form: FormData) {
  const back = leavePath(form, 'requests');
  const { supabase, input } = await hr(form, back, z.object({
    request_id: fields.uuid,
    decision: z.enum(['approve', 'decline']),
    note: z.string().max(500).optional(),
  }));
  const { data, error } = await supabase.rpc('decide_leave', {
    p_request: input.request_id,
    p_approve: input.decision === 'approve',
    p_note: input.note ?? null,
  });
  done(back, error, data === 'approved' ? 'Leave approved.' : data === 'cancelled' ? 'Leave cancelled.' : 'Done.');
}

export async function cancelLeave(form: FormData) {
  const back = leavePath(form, 'requests');
  const { supabase, input } = await hr(form, back, z.object({ request_id: fields.uuid, note: z.string().min(3).max(500) }));
  const { error } = await supabase.rpc('cancel_leave', { p_request: input.request_id, p_note: input.note });
  done(back, error, 'Leave cancelled and returned to their balance.');
}

/** HR records leave for someone (e.g. agreed in person, or in the past), then approves it. */
export async function recordLeave(form: FormData) {
  const back = leavePath(form, 'requests');
  const { supabase, club, input } = await hr(form, back, z.object({
    staff_year_id: fields.uuid,
    starts_on: fields.date,
    ends_on: fields.date,
    reason: z.string().max(500).optional(),
  }));
  const { data, error } = await supabase
    .from('leave_requests')
    .insert({
      org_id: club.id,
      staff_year_id: input.staff_year_id,
      starts_on: input.starts_on,
      ends_on: input.ends_on,
      reason: input.reason ?? null,
    })
    .select('id')
    .single();
  if (error) backWith(back, 'error', friendlyError(error));
  const decision = await supabase.rpc('decide_leave', { p_request: data.id, p_approve: true, p_note: 'Recorded by HR' });
  done(back, decision.error, 'Leave recorded and approved.');
}
