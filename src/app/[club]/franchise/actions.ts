'use server';

// Franchise administration: the owner and members with finance access only.
// The database recalculates sales and fees; these actions only record facts.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireFinance } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { readMonth } from '@/lib/sales-import';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'choose a month');
const directoryPath = (form: FormData) => pathFrom(form, (club) => `/${club}/franchise/directory`);

// -------------------------------------------------------------- directory --

export async function saveFranchise(form: FormData) {
  const back = directoryPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      franchise_id: fields.uuid.optional(),
      name: z.string().min(2).max(100),
      contact_email: fields.email.optional(),
      active: z.literal('on').optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const values = { name: input.name, contact_email: input.contact_email ?? null };
  const { error } = input.franchise_id
    ? await supabase.from('franchises').update({ ...values, is_active: input.active === 'on' })
        .eq('id', input.franchise_id).eq('org_id', club.id)
    : await supabase.from('franchises').insert({ ...values, org_id: club.id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.franchise_id ? 'Franchise saved.' : 'Franchise added. Now set its MSF rate.');
}

export async function addRate(form: FormData) {
  const back = directoryPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, franchise_id: fields.uuid, from_month: month, rate_percent: z.coerce.number().min(0).max(100) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('franchise_rates').insert({
    org_id: club.id,
    franchise_id: input.franchise_id,
    from_month: `${input.from_month}-01`,
    rate_percent: Math.round(input.rate_percent * 100) / 100,
  });
  if (error) backWith(back, 'error', error.code === '23505' ? 'There’s already a rate from that month.' : friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Rate saved. Fees from that month use it.');
}

export async function saveSetting(form: FormData) {
  const back = directoryPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      setting_id: fields.uuid.optional(),
      franchise_id: fields.uuid,
      name: z.string().min(2).max(100),
      starts_on: fields.date.optional(),
      ends_on: fields.date.optional(),
      msf_exempt: z.literal('on').optional(),
      exempt_reason: z.string().max(300).optional(),
      active: z.literal('on').optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const values = {
    franchise_id: input.franchise_id,
    name: input.name,
    starts_on: input.starts_on ?? null,
    ends_on: input.ends_on ?? null,
    msf_exempt: input.msf_exempt === 'on',
    exempt_reason: input.msf_exempt === 'on' ? (input.exempt_reason ?? null) : null,
    is_active: input.setting_id ? input.active === 'on' : true,
  };
  if (values.msf_exempt && (values.exempt_reason ?? '').length < 3) {
    backWith(back, 'error', 'Say why the setting is exempt from the fee.');
  }
  const { error } = input.setting_id
    ? await supabase.from('franchise_settings').update(values).eq('id', input.setting_id).eq('org_id', club.id)
    : await supabase.from('franchise_settings').insert({ ...values, org_id: club.id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Setting saved.');
}

/** Gives a setting its own MSF rate from a month, or (blank rate) puts it back on the franchise rate. */
export async function addSettingRate(form: FormData) {
  const back = directoryPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      setting_id: fields.uuid,
      from_month: month,
      rate_percent: z.coerce.number().min(0).max(100).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('setting_rates').insert({
    org_id: club.id,
    setting_id: input.setting_id,
    from_month: `${input.from_month}-01`,
    rate_percent: input.rate_percent == null ? null : Math.round(input.rate_percent * 100) / 100,
  });
  if (error) backWith(back, 'error', error.code === '23505' ? 'This setting already has a rate change from that month.' : friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.rate_percent == null ? 'Setting goes back to the franchise rate from that month.' : 'Setting rate saved. Fees from that month use it.');
}

// ----------------------------------------------------------------- import --

export type ImportState = { error?: string; values?: Record<string, string> };

/** Used with useActionState so a failed import keeps what was pasted. */
export async function importSales(_previous: ImportState, form: FormData): Promise<ImportState> {
  const values = Object.fromEntries(
    ['club', 'setting_id', 'month', 'orders', 'ledger'].map((k) => [k, String(form.get(k) ?? '')]),
  );
  const input = parseForm(
    z.object({
      club: fields.slug,
      setting_id: fields.uuid,
      month,
      orders: z.string().min(1, 'paste the orders table').max(2_000_000),
      ledger: z.string().min(1, 'paste the transactions table').max(2_000_000),
      replace: z.literal('on').optional(),
    }),
    form,
  );
  if (typeof input === 'string') return { error: input, values };

  let parsed;
  try {
    parsed = readMonth(input.orders, input.ledger, input.month);
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'The exports couldn’t be read.', values };
  }

  const { supabase, club } = await requireFinance(input.club);
  const { data, error } = await supabase.rpc('import_sales_month', {
    p_setting: input.setting_id,
    p_month: `${input.month}-01`,
    p_lines: parsed.lines,
    p_orders_source: input.orders,
    p_ledger_source: input.ledger,
    p_replace: input.replace === 'on',
  });
  if (error) return { error: friendlyError(error), values };

  const note = [
    `Imported ${parsed.summary.orderCount} orders and ${parsed.summary.refundCount} refunds.`,
    ...parsed.corrections,
  ].join(' ');
  redirect(`/${club.slug}/franchise/months/${data as string}?notice=${encodeURIComponent(note.slice(0, 280))}`);
}

// ------------------------------------------------------------- exclusions --

export async function setLineExcluded(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/franchise/months/${id('sales_month_id')}`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      sales_month_id: fields.uuid,
      line_id: fields.uuid,
      excluded: z.enum(['true', 'false']),
      reason: z.string().max(300).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('set_sales_line_excluded', {
    p_line: input.line_id,
    p_excluded: input.excluded === 'true',
    p_reason: input.reason ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.excluded === 'true' ? 'Entry left out. Totals and fee updated.' : 'Entry counted again.');
}
