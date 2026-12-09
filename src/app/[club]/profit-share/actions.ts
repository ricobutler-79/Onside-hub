'use server';

// School profit share: the owner and members with finance access only.
// The database works out every figure and guards each step (draft → ready →
// published); these actions only record what was entered or decided.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireFinance } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { linkSchoolLogin, sendApplicantLink, sendSchoolInvite } from '@/lib/applicant-login';
import { MONTH, parsePounds, percentToBps } from '@/lib/profit-share';
import { looksLikeWeekReport, readWeekReport, readWeeklySales, weekNumber } from '@/lib/profit-weeks';

const month = z.string().regex(MONTH, 'choose a month');
const sitePath = (form: FormData, open?: 'rate' | 'standing' | 'contacts' | 'agreement') =>
  pathFrom(form, (club, id) => `/${club}/profit-share/${id('site_id')}${open ? `?open=${open}` : ''}`);
/** Contacts are managed on a site's page, or from the School contacts tab on the profit share list. */
const contactsBack = (form: FormData) =>
  form.get('view') === 'list' ? pathFrom(form, (club) => `/${club}/profit-share?tab=contacts`) : sitePath(form, 'contacts');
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
  const back = sitePath(form, 'agreement');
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
      share_drafts: z.literal('on').optional(),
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
      share_drafts: input.share_drafts === 'on',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'site_id' },
  );
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Agreement saved. Published statements keep the terms they were issued under.');
}

export async function addRate(form: FormData) {
  const back = sitePath(form, 'rate');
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
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Rate saved. Months from then on use it.');
}

export async function deleteRate(form: FormData) {
  const back = sitePath(form, 'rate');
  const input = parseForm(z.object({ club: fields.slug, site_id: fields.uuid, rate_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_rates').delete().eq('id', input.rate_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Rate removed.');
}

export async function addContact(form: FormData) {
  const back = contactsBack(form);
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
  // Invite them straight away, so nobody has to remember a separate "Send sign-in link" step.
  const { data: site } = await supabase.from('sites').select('name').eq('id', input.site_id).eq('org_id', club.id).maybeSingle();
  let emailed = false;
  try {
    emailed = (await sendSchoolInvite(email, {
      name: input.name, clubName: club.name, siteName: (site?.name as string | undefined) ?? 'your school',
    })) === 'sent';
  } catch {
    emailed = false;
  }
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(
    back,
    emailed ? 'notice' : 'error',
    emailed
      ? `${input.name} has been emailed an invitation to ${email}. If it doesn’t arrive, ask them to check junk, or press “Send link” beside their name.`
      : `${input.name} was added, but the invitation email couldn’t be sent. Press “Send link” beside their name.`,
  );
}

export async function removeContact(form: FormData) {
  const back = contactsBack(form);
  const input = parseForm(z.object({ club: fields.slug, site_id: fields.uuid, contact_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('school_contacts').delete().eq('id', input.contact_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Contact removed. They can no longer see statements.');
}

export async function sendContactLink(form: FormData) {
  const back = contactsBack(form);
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
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', input.kind === 'income' ? 'Income added.' : 'Cost added.');
}

/** Change a hand-entered line. The database refuses weekly-sales and standing-cost lines, and any month that isn't a draft. */
export async function updateLine(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      line_id: fields.uuid,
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
  const { data, error } = await supabase.from('profit_lines')
    .update({
      line_date: input.line_date ?? null,
      category: input.kind === 'income' ? 'Income' : input.category,
      description: input.description,
      amount_pence: input.amount,
      recurring: input.kind === 'cost' && input.recurring === 'on',
    })
    .eq('id', input.line_id).eq('org_id', club.id).eq('kind', input.kind)
    .select('id');
  if (error) backWith(back, 'error', friendlyError(error));
  if (!data?.length) backWith(back, 'error', 'That line couldn’t be found. It may have been removed.');
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', input.kind === 'income' ? 'Income updated.' : 'Cost updated.');
}

export async function deleteLine(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, line_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_lines').delete().eq('id', input.line_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Line removed.');
}

export async function copyRecurring(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { data, error } = await supabase.rpc('copy_recurring_costs', { p_month: input.month_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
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
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Note saved.');
}

export async function markReady(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid, confirmed: z.literal('on').optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('mark_profit_ready', { p_month: input.month_id, p_confirmed: input.confirmed === 'on' });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Marked as ready. Someone else with finance access can now publish it.');
}

export async function reopenMonth(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('reopen_profit_month', { p_month: input.month_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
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
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Withdrawn. The school can no longer see it.');
}

// ----------------------------------------------------------- weekly sales --

const year = z.coerce.number().int().min(2000).max(2100);
const weeksPath = (form: FormData) => {
  const value = String(form.get('month') ?? '');
  return pathFrom(form, (club, id) => `/${club}/profit-share/${id('site_id')}/weeks${MONTH.test(value) ? `?month=${value}` : ''}`);
};

/** Paste a year's (or a few weeks') sales. The database splits weeks between months and writes the income lines. */
export async function saveWeeklySales(form: FormData) {
  const back = weeksPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug, site_id: fields.uuid, year,
      sales: z.string().min(1).max(8000),
      week_start: fields.date,
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  // The week chosen on the page (by its dates): where a report goes, or where a plain column of amounts starts.
  const first = weekNumber(input.year, input.week_start);
  if (first === null) backWith(back, 'error', 'Choose a week from the list.');
  // Either one week's report from the booking system (gross total and the days it traded), or a list of weeks.
  let rows: { week_start: string; amount_pence: number; traded_days?: number[] }[] | string;
  if (looksLikeWeekReport(input.sales)) {
    const report = readWeekReport(input.sales);
    rows = typeof report === 'string' ? report : [{ week_start: input.week_start, ...report }];
  } else {
    rows = readWeeklySales(input.sales, input.year, first);
  }
  if (typeof rows === 'string') backWith(back, 'error', rows);
  const { supabase } = await requireFinance(input.club);
  const { data, error } = await supabase.rpc('save_week_sales', { p_site: input.site_id, p_rows: rows });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.split('?')[0]!);
  const changed = Number(data ?? 0);
  backWith(back, 'notice', changed === 0 ? 'Nothing changed: those figures were already in.'
    : `${changed} week${changed === 1 ? '' : 's'} saved and put into the right months.`);
}

/** Change or clear one week, or set how a split week is shared between its two months. */
export async function saveWeek(form: FormData) {
  const back = weeksPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug, site_id: fields.uuid, year,
      week_start: fields.date,
      intent: z.enum(['save', 'clear']),
      amount: pounds.optional(),
      first_part: pounds.optional(),
      split: z.literal('yes').optional(),
      report: z.string().max(8000).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  // A pasted report for this week gives the gross total and the days traded.
  const report = input.intent === 'save' && input.report ? readWeekReport(input.report) : null;
  if (typeof report === 'string') backWith(back, 'error', report);
  if (input.intent === 'save' && !report && input.amount === undefined) backWith(back, 'error', 'Paste the week’s report or enter its sales.');
  // Days traded: none ticked means "the days the club is open".
  const traded = [...new Set(form.getAll('traded_days').map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 5))].sort();
  const row = input.intent === 'clear'
    ? { week_start: input.week_start, remove: true }
    : {
        week_start: input.week_start,
        amount_pence: report ? report.amount_pence : input.amount,
        traded_days: report ? report.traded_days : traded.length ? traded : null,
        // a split week's form always sends this: blank means "split it by days open"
        ...(input.split === 'yes' ? { first_part_pence: input.first_part ?? null } : {}),
      };
  const { supabase } = await requireFinance(input.club);
  const { error } = await supabase.rpc('save_week_sales', { p_site: input.site_id, p_rows: [row] });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.split('?')[0]!);
  backWith(back, 'notice', input.intent === 'clear' ? 'Week cleared.' : 'Week saved.');
}

// --------------------------------------------------------- standing costs --

/** A cost the database adds to every draft month from a given month (utilities, employer NI, corporation tax…). */
export async function addStandingCost(form: FormData) {
  const back = sitePath(form, 'standing');
  const input = parseForm(
    z.object({
      club: fields.slug, site_id: fields.uuid,
      label: z.string().min(1).max(80),
      category: z.string().min(1).max(80),
      basis: z.enum(['fixed', 'percent_of_staffing', 'percent_of_profit']),
      value: z.string().min(1).max(20),
      from_month: month,
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const amount = input.basis === 'fixed' ? parsePounds(input.value) : null;
  const rate = input.basis === 'fixed' ? null : percentToBps(input.value);
  if (input.basis === 'fixed' && (amount === null || amount < 0)) backWith(back, 'error', 'Enter the monthly amount, like 150.00.');
  if (input.basis !== 'fixed' && rate === null) backWith(back, 'error', 'Enter the percentage, like 15 or 13.8.');
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_standing_costs').insert({
    org_id: club.id, site_id: input.site_id, label: input.label, category: input.category, basis: input.basis,
    amount_pence: amount, rate_bps: rate, from_month: `${input.from_month}-01`,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Standing cost added to every draft month from then on. Published statements are unchanged.');
}

export async function removeStandingCost(form: FormData) {
  const back = sitePath(form, 'standing');
  const input = parseForm(z.object({ club: fields.slug, standing_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireFinance(input.club);
  const { error } = await supabase.from('profit_standing_costs').delete().eq('id', input.standing_id).eq('org_id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Removed from draft months. Published statements keep it.');
}

export async function copyCostsForward(form: FormData) {
  const back = monthPath(form);
  const input = parseForm(z.object({ club: fields.slug, month_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase } = await requireFinance(input.club);
  const { data, error } = await supabase.rpc('copy_costs_to_next_month', { p_month: input.month_id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', data ? `${data} cost${data === 1 ? '' : 's'} copied into next month.` : 'Next month already has these costs.');
}
