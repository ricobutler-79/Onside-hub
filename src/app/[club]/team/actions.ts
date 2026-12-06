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
  return path !== '/' && /^(invite|checks)$/.test(tab) ? `${path}?tab=${tab}` : path;
};

export async function inviteMember(form: FormData) {
  const back = teamPath(form);
  const input = parseForm(z.object({ club: fields.slug, email: fields.email, role }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  // Proves the caller is this club's owner before the privileged client is touched.
  const { supabase, club } = await requireMember(input.club, OWNER);

  const { data: added, error: addError } = await supabase.rpc('add_existing_member', {
    p_org: club.id,
    p_email: input.email,
    p_role: input.role,
  });
  if (addError) backWith(back, 'error', friendlyError(addError));
  if (added) {
    revalidatePath(back.replace(/\?.*$/, ''));
    backWith(back, 'notice', `${input.email} already had an account and has been added.`);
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

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', `Invitation sent to ${input.email}.`);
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
      signing_secret: z.string().min(16).max(500).regex(/^\S+$/),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Paste the full API key and webhook signing token from Zinc.');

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
    p_signing_secret: input.signing_secret,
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
