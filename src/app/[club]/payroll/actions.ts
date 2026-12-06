'use server';

// Payroll: the owner and members with finance access. Pay is worked out and
// frozen by the database when a shift is confirmed; a handed-over period is
// locked until the owner reopens it.

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireFinance } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { escapeHtml, sendEmail } from '@/lib/email';
import { formatDate } from '@/lib/labels';
import { parsePounds } from '@/lib/profit-share';
import { PERIOD, payrollCsv, type HolidayCsvLine, type PayrollCsvLine } from '@/lib/rota';
import type { PayrollLineRow } from '@/lib/types';

const period = z.string().regex(PERIOD, 'choose a pay period');
const periodPath = (form: FormData) => {
  const value = String(form.get('period') ?? '');
  return pathFrom(form, (club) => `/${club}/payroll${PERIOD.test(value) ? `?period=${value}` : ''}`);
};
// Back to the pay rates page, keeping the name search and setting filter (encoded, never used as a path).
const setupPath = (form: FormData) => pathFrom(form, (club) => {
  const keep = ['q', 'setting']
    .map((key) => [key, String(form.get(key) ?? '').slice(0, 80).trim()] as const)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
  return `/${club}/payroll/setup${keep.length ? `?${keep.join('&')}` : ''}`;
});
const minutes = z.coerce.number().int().min(0).max(1440);

// ------------------------------------------------------------ decisions --

export async function confirmPay(form: FormData) {
  const back = periodPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, shift_id: fields.uuid, worked: minutes, break: minutes, reason: z.string().max(500).optional() }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('confirm_shift_pay', {
    p_shift: input.shift_id, p_worked: input.worked, p_break: input.break, p_reason: input.reason ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Shift confirmed.');
}

/** Confirm every past, unreviewed shift in the period exactly as rostered. */
export async function confirmAllAsRostered(form: FormData) {
  const back = periodPath(form);
  const input = parseForm(z.object({ club: fields.slug, period }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const today = new Date().toISOString().slice(0, 10);
  const { data } = await supabase.from('payroll_lines').select('shift_id, scheduled_minutes, scheduled_break, basis')
    .eq('org_id', club.id).eq('period', input.period).is('decision', null).lte('shift_date', today);
  const lines = (data ?? []) as Pick<PayrollLineRow, 'shift_id' | 'scheduled_minutes' | 'scheduled_break' | 'basis'>[];
  let done = 0;
  let skipped = 0;
  for (const line of lines) {
    if (!line.basis) { skipped++; continue; }
    const { error } = await supabase.rpc('confirm_shift_pay', {
      p_shift: line.shift_id, p_worked: line.scheduled_minutes + line.scheduled_break, p_break: line.scheduled_break,
    });
    if (error) backWith(back, 'error', `${done} confirmed, then: ${friendlyError(error)}`);
    done++;
  }
  revalidatePath(back);
  backWith(back, 'notice', `${done} shift${done === 1 ? '' : 's'} confirmed as rostered.${skipped ? ` ${skipped} skipped: set the pay rate first.` : ''}`);
}

export async function excludePay(form: FormData) {
  const back = periodPath(form);
  const input = parseForm(z.object({ club: fields.slug, shift_id: fields.uuid, reason: z.string().min(3).max(500) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('exclude_shift_pay', { p_shift: input.shift_id, p_reason: input.reason });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Shift left out of payroll.');
}

export async function clearPay(form: FormData) {
  const back = periodPath(form);
  const input = parseForm(z.object({ club: fields.slug, shift_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('clear_shift_pay', { p_shift: input.shift_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Decision cleared. The shift can be changed on the rota again.');
}

// -------------------------------------------------------------- handover --

/** Locks the period and records the fingerprint of the file you download next. */
export async function handOver(form: FormData) {
  const back = periodPath(form);
  const input = parseForm(z.object({ club: fields.slug, period }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  // Same query as the export route, so the fingerprint matches the file downloaded.
  const [{ data }, { data: holiday }] = await Promise.all([
    supabase.from('payroll_lines')
      .select('person_name, shift_date, site_name, label, basis, hourly_pence, worked_minutes, break_minutes, amount_pence, reason')
      .eq('org_id', club.id).eq('period', input.period).eq('decision', 'confirmed'),
    supabase.from('holiday_pay_lines')
      .select('person_name, method, rate_bp, from_period, to_period, earnings_pence, holiday_pence')
      .eq('org_id', club.id).eq('period', input.period),
  ]);
  const csv = payrollCsv(input.period, (data ?? []) as PayrollCsvLine[], (holiday ?? []) as HolidayCsvLine[]);
  const sha256 = createHash('sha256').update(csv).digest('hex');
  const { error } = await supabase.rpc('hand_over_payroll', { p_org: club.id, p_period: input.period, p_sha256: sha256 });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Handed over and locked. Download the file and send it to your payroll provider securely.');
}

export async function reopenPeriod(form: FormData) {
  const back = periodPath(form);
  const input = parseForm(z.object({ club: fields.slug, handover_id: fields.uuid, reason: z.string().min(5).max(500) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('reopen_payroll', { p_handover: input.handover_id, p_reason: input.reason });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Reopened. Hand it over again once it’s right, and tell your payroll provider which file replaces which.');
}

// ----------------------------------------------------------------- set-up --

export async function addPayRate(form: FormData) {
  const back = setupPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      person_id: fields.uuid,
      from_date: fields.date,
      basis: z.enum(['hourly', 'salary']),
      hourly: z.string().max(12).optional(),
      reason: z.string().max(300).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  let hourlyPence: number | null = null;
  if (input.basis === 'hourly') {
    hourlyPence = parsePounds(input.hourly ?? '');
    if (!hourlyPence || hourlyPence < 1) backWith(back, 'error', 'Enter the hourly rate, e.g. 12.60.');
  }
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('pay_rates').insert({
    org_id: club.id, person_id: input.person_id, from_date: input.from_date, basis: input.basis,
    hourly_pence: hourlyPence, reason: input.reason ?? null,
  });
  if (error) backWith(back, 'error', error.code === '23505' ? 'There’s already a rate from that date.' : friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Pay rate saved. Shifts from that date use it; confirmed pay isn’t changed.');
}

/** How a person's 12.07% holiday pay is paid. Worked out by the database when shifts are confirmed. */
export async function saveHolidayMethod(form: FormData) {
  const back = setupPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, person_id: fields.uuid, method: z.enum(['rolled_up', 'termly', 'none']) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('holiday_pay_settings')
    .upsert({ org_id: club.id, person_id: input.person_id, method: input.method }, { onConflict: 'person_id' });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Holiday pay saved. It applies to shifts confirmed from now on.');
}

/** Set the holiday pay method for everyone listed (the hourly staff shown by the page's filters). */
export async function saveHolidayMethodForAll(form: FormData) {
  const back = setupPath(form);
  const input = parseForm(z.object({ club: fields.slug, method: z.enum(['rolled_up', 'termly', 'none']) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const ids = z.array(fields.uuid).min(1).max(300).safeParse(form.getAll('person_ids').map(String));
  if (!ids.success) backWith(back, 'error', 'Nobody to change. Adjust the filter and try again.');
  const { supabase, club } = await requireFinance(input.club);
  const people = [...new Set(ids.data)];
  const { error } = await supabase.from('holiday_pay_settings')
    .upsert(people.map((person_id) => ({ org_id: club.id, person_id, method: input.method })), { onConflict: 'person_id' });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.split('?')[0]!);
  backWith(back, 'notice', `Holiday pay saved for ${people.length} ${people.length === 1 ? 'person' : 'people'}.`);
}

export async function savePayrollEmail(form: FormData) {
  const back = setupPath(form);
  const input = parseForm(z.object({ club: fields.slug, payroll_email: fields.email.optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('payroll_settings')
    .upsert({ org_id: club.id, payroll_email: input.payroll_email?.toLowerCase() ?? null, updated_at: new Date().toISOString() });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Saved.');
}

/** Ask the payroll provider to invite a new starter to payroll. */
export async function sendPayrollRequest(form: FormData) {
  const back = setupPath(form);
  const input = parseForm(z.object({ club: fields.slug, person_id: fields.uuid, note: z.string().max(500).optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const [{ data: settings }, { data: person }] = await Promise.all([
    supabase.from('payroll_settings').select('payroll_email').eq('org_id', club.id).maybeSingle(),
    supabase.from('people').select('first_name, last_name, email, setting, start_date').eq('org_id', club.id)
      .eq('id', input.person_id).maybeSingle(),
  ]);
  const to = (settings as { payroll_email: string | null } | null)?.payroll_email;
  if (!to) backWith(back, 'error', 'Add your payroll provider’s email address first.');
  const p = person as { first_name: string; last_name: string; email: string | null; setting: string | null; start_date: string | null } | null;
  if (!p) backWith(back, 'error', 'Person not found.');
  if (!p.email) backWith(back, 'error', 'Add the person’s email address first: payroll needs it to invite them.');

  const lines = [
    `Full name: ${p.first_name} ${p.last_name}`,
    `Email address: ${p.email}`,
    p.setting && `Setting: ${p.setting}`,
    p.start_date && `Start date: ${formatDate(p.start_date)}`,
    input.note && `Note: ${input.note}`,
  ].filter(Boolean) as string[];
  const sent = await sendEmail({
    to,
    subject: `Payroll invitation needed — ${p.first_name} ${p.last_name}`,
    html: `<p>Hello,</p><p>Please send a payroll invitation to this new starter:</p><p>${lines.map(escapeHtml).join('<br>')}</p>
      <p>Thank you,<br>${escapeHtml(club.name)}</p>`,
  });
  if (!sent) backWith(back, 'error', 'The email couldn’t be sent. Check the email settings (RESEND_API_KEY) and try again.');
  const { error } = await supabase.from('payroll_requests')
    .insert({ org_id: club.id, person_id: input.person_id, sent_to: to, note: input.note ?? null });
  if (error) backWith(back, 'error', `Sent, but not recorded: ${friendlyError(error)}`);
  revalidatePath(back);
  backWith(back, 'notice', `Payroll request sent to ${to}.`);
}
