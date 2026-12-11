'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { createAdminClient } from '@/lib/supabase/admin';
import { env } from '@/lib/env';
import { ZincError, getZincCredentials, listPackages } from '@/lib/zinc';

const OWNER: ['owner'] = ['owner'];
const role = z.enum(['owner', 'hr_manager', 'recruiter', 'staff']);

/** Back to Team & access, on the tab the form was sent from. */
const teamPath = (form: FormData) => {
  const path = pathFrom(form, (club) => `/${club}/team`);
  const tab = String(form.get('tab') ?? '');
  return path !== '/' && /^(invite|checks|training)$/.test(tab) ? `${path}?tab=${tab}` : path;
};

export async function inviteMember(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, email: fields.email, role, can_finance: z.literal('on').optional(), can_operations: z.literal('on').optional() }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  // Proves the caller is this club's owner before the privileged client is touched.
  const { supabase, club } = await requireMember(input.club, OWNER);

  // Finance and operations access chosen on the invitation. Set with the owner's own session,
  // exactly as the switches on the team list do, so row level security still applies.
  const access = { can_finance: input.can_finance === 'on', can_operations: input.can_operations === 'on' };
  const giveAccess = async (userId: string) => {
    if (!access.can_finance && !access.can_operations) return null;
    const { error } = await supabase.from('memberships').update(access).eq('org_id', club.id).eq('user_id', userId);
    return error;
  };
  const extras = [access.can_finance && 'finance', access.can_operations && 'operations'].filter(Boolean).join(' and ');
  const withAccess = extras ? `, with ${extras} access` : '';

  const { data: added, error: addError } = await supabase.rpc('add_existing_member', {
    p_org: club.id,
    p_email: input.email,
    p_role: input.role,
  });
  if (addError) backWith(back, 'error', friendlyError(addError));
  if (added) {
    // They already have a login. Find their membership here to apply the access chosen.
    const { data: team } = await supabase.rpc('team_members', { p_org: club.id });
    const existing = ((team ?? []) as { user_id: string; email: string }[]).find((m) => m.email.toLowerCase() === input.email.toLowerCase());
    const accessError = existing ? await giveAccess(existing.user_id) : null;
    revalidatePath(back.replace(/\?.*$/, ''));
    if (accessError) backWith(back, 'error', `${input.email} has been added, but the extra access couldn’t be set. Use the switches on the team list.`);
    backWith(back, 'notice', `${input.email} already had an account and has been added${withAccess}.`);
  }

  const { data: invite, error: inviteError } = await createAdminClient().auth.admin.inviteUserByEmail(
    input.email,
    { redirectTo: `${env.siteUrl}/auth/confirm` },
  );
  if (inviteError || !invite.user) backWith(back, 'error', 'The invitation could not be sent. Please try again.');

  // Membership is added with the owner's own session, so row level security still applies.
  const { error } = await supabase
    .from('memberships')
    .insert({ org_id: club.id, user_id: invite.user.id, role: input.role });
  if (error) backWith(back, 'error', friendlyError(error));
  const accessError = await giveAccess(invite.user.id);

  revalidatePath(back.replace(/\?.*$/, ''));
  if (accessError) backWith(back, 'error', `Invitation sent to ${input.email}, but the extra access couldn’t be set. Use the switches on the team list.`);
  backWith(back, 'notice', `Invitation sent to ${input.email}${withAccess}. The link works once and lasts an hour.`);
}

/** A fresh invitation for someone on the team who has never signed in (their first link ran out or went missing). */
export async function resendInvite(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(z.object({ club: fields.slug, user_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  // Proves the caller is this club's owner before the privileged client is touched.
  const { supabase, club } = await requireMember(input.club, OWNER);
  // Only someone on this club's team who has never signed in: the database decides both.
  const [{ data: waiting }, { data: team }] = await Promise.all([
    supabase.rpc('team_not_signed_in', { p_org: club.id }),
    supabase.rpc('team_members', { p_org: club.id }),
  ]);
  const member = ((team ?? []) as { user_id: string; email: string }[]).find((m) => m.user_id === input.user_id);
  if (!member || !((waiting ?? []) as string[]).includes(input.user_id)) {
    backWith(back, 'error', 'They have already signed in. They can use “Forgotten your password?” on the sign-in page.');
  }

  const { error } = await createAdminClient().auth.admin.inviteUserByEmail(member.email, { redirectTo: `${env.siteUrl}/auth/confirm` });
  if (error) {
    backWith(back, 'error', error.status === 429
      ? 'An invitation was sent a moment ago. Wait a minute and try again.'
      : 'The invitation could not be sent. Please try again.');
  }
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', `New invitation sent to ${member.email}. The link works once and lasts an hour.`);
}

export async function changeRole(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(z.object({ club: fields.slug, user_id: fields.uuid, role }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, OWNER);
  const { error } = await supabase
    .from('memberships')
    .update({ role: input.role })
    .eq('org_id', club.id)
    .eq('user_id', input.user_id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Role updated.');
}

export async function removeMember(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(z.object({ club: fields.slug, user_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, OWNER);
  const { error } = await supabase
    .from('memberships')
    .delete()
    .eq('org_id', club.id)
    .eq('user_id', input.user_id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Removed from the club.');
}

/** For someone who has lost their phone: they will set up two-step sign-in again. */
export async function resetTwoStep(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(z.object({ club: fields.slug, user_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club, userId } = await requireMember(input.club, OWNER);
  if (input.user_id === userId) backWith(back, 'error', 'Ask another owner to reset your own two-step sign-in.');

  // Only act on people who belong to this club.
  const { data: member } = await supabase
    .from('memberships')
    .select('user_id')
    .eq('org_id', club.id)
    .eq('user_id', input.user_id)
    .maybeSingle();
  if (!member) backWith(back, 'error', 'That person is not in this club.');

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: input.user_id });
  if (error) backWith(back, 'error', 'Could not reset two-step sign-in. Please try again.');
  for (const factor of data.factors) {
    await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId: input.user_id });
  }
  backWith(back, 'notice', 'Two-step sign-in reset. They’ll set it up again next time they sign in.');
}

// ------------------------------------------------------------------- Zinc --

export async function connectZinc(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      api_key: z.string().min(16).max(500).regex(/^\S+$/),
      signing_secret: z.union([z.literal(''), z.string().min(16).max(500).regex(/^\S+$/)]).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Paste the full API key from Zinc. If you add a webhook signing token, paste all of it.');

  const { supabase, club } = await requireMember(input.club, OWNER);
  // Prove the key works before saving it.
  try {
    await listPackages(input.api_key);
  } catch (error) {
    backWith(back, 'error', error instanceof ZincError ? error.message : 'Couldn’t reach Zinc. Please try again.');
  }
  const { error } = await supabase.rpc('connect_zinc', {
    p_org: club.id,
    p_api_key: input.api_key,
    p_signing_secret: input.signing_secret || null,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Zinc connected. Now choose the package to use.');
}

export async function chooseZincPackage(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(z.object({ club: fields.slug, package_id: z.string().min(1).max(100) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, OWNER);
  let chosen;
  try {
    const credentials = await getZincCredentials(club.id);
    if (!credentials) throw new ZincError('Connect Zinc first.');
    chosen = (await listPackages(credentials.apiKey)).find((p) => p.id === input.package_id);
  } catch (error) {
    backWith(back, 'error', error instanceof ZincError ? error.message : 'Couldn’t reach Zinc. Please try again.');
  }
  if (!chosen) backWith(back, 'error', 'That package isn’t available in your Zinc account.');

  const { error } = await supabase.rpc('set_zinc_package', {
    p_org: club.id,
    p_package_id: chosen.id,
    p_package_name: chosen.name,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', `Background checks will use “${chosen.name}”.`);
}

export async function disconnectZinc(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(z.object({ club: fields.slug }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, OWNER);
  const { error } = await supabase.rpc('disconnect_zinc', { p_org: club.id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Zinc disconnected and the stored keys deleted.');
}

/** Finance (franchises, profit share, payroll) or operations (Pulse, rota) access. */
export async function setAccess(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      user_id: fields.uuid,
      area: z.enum(['finance', 'operations']),
      allowed: z.enum(['true', 'false']),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, OWNER);
  const column = input.area === 'finance' ? 'can_finance' : 'can_operations';
  const { error } = await supabase
    .from('memberships')
    .update({ [column]: input.allowed === 'true' })
    .eq('org_id', club.id)
    .eq('user_id', input.user_id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  const label = input.area === 'finance' ? 'Finance' : 'Operations';
  backWith(back, 'notice', input.allowed === 'true' ? `${label} access given.` : `${label} access removed.`);
}

/** Who the hub emails to set new starters up on the training portal. Empty switches it off. */
export async function setTrainingContact(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      name: z.string().max(120).optional(),
      email: z.email().max(254).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Enter a valid email address for the training contact.');

  const { supabase, club } = await requireMember(input.club, OWNER);
  const email = input.email ? input.email.toLowerCase() : null;
  const { error } = await supabase
    .from('organisations')
    .update({ training_contact_name: email ? (input.name || null) : null, training_contact_email: email })
    .eq('id', club.id);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', email ? 'Training contact saved.' : 'Training contact removed. No set-up emails will be sent.');
}
