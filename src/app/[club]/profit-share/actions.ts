'use server';

// School profit share: the owner and members with finance access only.
// The database works out every figure and guards each step (draft → ready →
// published); these actions only record what was entered or decided.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireFinance } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { linkSchoolLogin, sendApplicantLink } from '@/lib/applicant-login';
import { MONTH, parsePounds, percentToBps } from '@/lib/profit-share';

const month = z.string().regex(MONTH, 'choose a month');
const sitePath = (form: FormData) => pathFrom(form, (club, id) => `/${club}/profit-share/${id('site_id')}`);
const monthPath = (form: FormData) => {
  const value = String(form.get('month') ?? '');
  return pathFrom(form, (club, id) => `/${club}/profit-share/${id('site_id')}/${MONTH.test(value) ? value : ''}`);
};
const pounds = z.string().max(20).transform((value, ctx) => {
  const pence = parsePounds(value);
  if (pence === null) {
    ctx.addIssue({ code: 'custom', message: 'enter an amount like 1234.50' });
    return z.NEVER;
  }
  return pence;
});

// ---------------------------------------------------------------- set-up --

export async function saveAgreement(form: FormData) {
  const back = sitePath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      site_id: fields.uuid,
      starts_month: month,
      income_basis: z.enum(['received', 'earned']),
      amount_basis: z.enum(['vat_included', 'vat_excluded', 'not_applicable']),
      loss_rule: z.enum(['zero_school_share', 'share_loss']),
      cost_visibility: z.enum(['category', 'itemised']),
      agreement_note: z.string().max(2000).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_agreements').upsert(
    {
      org_id: club.id,
      site_id: input.site_id,
      starts_month: `${input.starts_month}-01`,
      income_basis: input.income_basis,
      amount_basis: input.amount_basis,
      loss_rule: input.loss_rule,
      cost_visibility: input.cost_visibility,
      agreement_note: input.agreement_note ?? '',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'site_id' },
  );
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Agreement saved. Published statements keep the terms they were issued under.');
}

export async function addRate(form: FormData) {
  const back = sitePath(form);
  const input = parseForm(
    z.object({ club: fields.slug, site_id: fields.uuid, from_month: month, percent: z.string().max(8) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const bps = percentToBps(input.percent);
  if (bps === null) backWith(back, 'error', 'Enter the school’s percentage, e.g. 25 or 33.33.');
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_rates').insert({
    org_id: club.id,
    site_id: input.site_id,
    from_month: `${input.from_month}-01`,
    school_share_bps: bps,
  });
  if (error) backWith(back, 'error', error.code === '23505' ? 'There’s already a rate from that month. Remove it first.' : friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Rate saved. Months from then on use it.');
}

export async function deleteRate(form: FormData) {
  const back = sitePath(form);
  const input = parseForm(z.object({ club: fields.slug, site_id: fields.uuid, rate_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_rates').delete().eq('id', input.rate_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Rate removed.');
}

export async function addContact(form: FormData) {
  const back = sitePath(form);
  const input = parseForm(
    z.object({ club: fields.slug, site_id: fields.uuid, name: z.string().min(2).max(120), email: fields.email }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const email = input.email.toLowerCase();
  const { data, error } = await supabase
    .from('school_contacts')
    .insert({ org_id: club.id, site_id: input.site_id, name: input.name, email })
    .select('id')
    .single();
  if (error || !data) backWith(back, 'error', error?.code === '23505' ? 'That person is already a contact.' : friendlyError(error));

  let result: 'linked' | 'team-member';
  try {
    result = await linkSchoolLogin(data.id, email);
  } catch {
    backWith(back, 'error', 'The contact was added, but their sign-in couldn’t be set up. Try “Send sign-in link”.');
  }
  if (result === 'team-member') {
    await supabase.from('school_contacts').delete().eq('id', data.id);
    backWith(back, 'error', 'That email belongs to a team member. School contacts need their own email address.');
  }
  revalidatePath(back);
  backWith(back, 'notice', `${input.name} can now sign in to the Onside portal at /apply with ${email}.`);
}

export async function removeContact(form: FormData) {
  const back = sitePath(form);
  const input = parseForm(z.object({ club: fields.slug, site_id: fields.uuid, contact_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('school_contacts').delete().eq('id', input.contact_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Contact removed. They can no longer see statements.');
}

export async function sendContactLink(form: FormData) {
  const back = sitePath(form);
  const input = parseForm(z.object({ club: fields.slug, site_id: fields.uuid, contact_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { data } = await supabase.from('school_contacts').select('id, email, user_id')
    .eq('id', input.contact_id).eq('org_id', club.id).maybeSingle();
  if (!data) backWith(back, 'error', 'Contact not found.');
  let outcome: 'sent' | 'team-member' | 'failed';
  try {
    const linked = data.user_id ? 'linked' : await linkSchoolLogin(data.id, data.email);
    outcome = linked === 'team-member' ? linked : await sendApplicantLink(data.email);
  } catch {
    outcome = 'failed';
  }
  if (outcome === 'team-member') backWith(back, 'error', 'That email belongs to a team member.');
  if (outcome === 'failed') backWith(back, 'error', 'The sign-in link couldn’t be sent. Please try again.');
  backWith(back, 'notice', `Sign-in link sent to ${data.email}.`);
}

// ---------------------------------------------------------------- months --

/** Open (creating if needed) a site's working month. */
export async function openMonth(form: FormData) {
  const input = parseForm(z.object({ club: fields.slug, site_id: fields.uuid, month }), form);
  if (typeof input === 'string') backWith(pathFrom(form, (club) => `/${club}/profit-share`), 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_months')
    .upsert({ org_id: club.id, site_id: input.site_id, month: `${input.month}-01` }, { onConflict: 'site_id,month', ignoreDuplicates: true });
  if (error) backWith(`/${club.slug}/profit-share`, 'error', friendlyError(error));
  redirect(`/${club.slug}/profit-share/${input.site_id}/${input.month}`);
}

export async function addLine(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      site_id: fields.uuid,
      month,
      month_id: fields.uuid,
      kind: z.enum(['income', 'cost']),
      line_date: fields.date.optional(),
      category: z.string().min(1).max(80).optional(),
      description: z.string().min(1).max(160),
      amount: pounds,
      recurring: z.literal('on').optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  if (input.kind === 'cost' && !input.category) backWith(back, 'error', 'Choose a cost category.');
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_lines').insert({
    org_id: club.id,
    month_id: input.month_id,
    kind: input.kind,
    line_date: input.line_date ?? null,
    category: input.kind === 'income' ? 'Income' : input.category,
    description: input.description,
    amount_pence: input.amount,
    recurring: input.kind === 'cost' && input.recurring === 'on',
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', input.kind === 'income' ? 'Income added.' : 'Cost added.');
}

export async function deleteLine(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, line_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_lines').delete().eq('id', input.line_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Line removed.');
}

export async function copyRecurring(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { data, error } = await supabase.rpc('copy_recurring_costs', { p_month: input.month_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', data ? `Copied ${data} recurring cost${data === 1 ? '' : 's'} from last month.` : 'No new recurring costs to copy.');
}

export async function saveSchoolNote(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid, school_note: z.string().max(2000).optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_months').update({ school_note: input.school_note ?? '' })
    .eq('id', input.month_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Note saved.');
}

export async function markReady(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid, confirmed: z.literal('on').optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('mark_profit_ready', { p_month: input.month_id, p_confirmed: input.confirmed === 'on' });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Marked as ready. Someone else with finance access can now publish it.');
}

export async function reopenMonth(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('reopen_profit_month', { p_month: input.month_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Reopened. The school still sees the last published statement until you publish again.');
}

export async function publishMonth(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid, reason: z.string().max(1000).optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { data, error } = await supabase.rpc('publish_profit_month', { p_month: input.month_id, p_reason: input.reason ?? null });
  if (error || !data) backWith(back, 'error', friendlyError(error));
  revalidatePath(`/${club.slug}/profit-share`);
  redirect(`/${club.slug}/profit-share/statements/${data}?notice=${encodeURIComponent('Published. The school can see it in the Onside portal.')}`);
}

export async function withdrawStatement(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/profit-share/statements/${id('statement_id')}`);
  const input = parseForm(z.object({ club: fields.slug, statement_id: fields.uuid, reason: z.string().min(5).max(1000) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('withdraw_profit_statement', { p_statement: input.statement_id, p_reason: input.reason });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Withdrawn. The school can no longer see it.');
}
