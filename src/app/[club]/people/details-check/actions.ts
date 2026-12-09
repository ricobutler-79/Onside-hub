'use server';

// "Check your details" invitations. HR managers and owners only; people are read with the
// caller's own session, so row level security decides who they can invite.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { MAX_INVITES_PER_SEND, canRemind, type DetailsCheck } from '@/lib/details-check';
import { inviteStaffToCheckDetails } from '@/lib/staff-invite';

const schema = z.object({
  club: fields.slug,
  scope: z.enum(['new', 'remind', 'one']),
  person_id: fields.uuid.optional(),
  sure: z.literal('on').optional(),
});

export async function inviteStaffDetails(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/people/details-check`);
  const input = parseForm(schema, form);
  if (typeof input === 'string') backWith(back, 'error', input);
  if (input.scope !== 'one' && !input.sure) backWith(back, 'error', 'Tick the box to confirm you want to email everyone in the list.');
  if (input.scope === 'one' && !input.person_id) backWith(back, 'error', 'Choose who to email.');

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const [{ data: peopleRows }, { data: checkRows }] = await Promise.all([
    supabase.from('people').select('id, first_name, email').eq('org_id', club.id).eq('status', 'active').not('email', 'is', null).order('first_name').limit(1000),
    supabase.from('detail_checks').select('person_id, invited_at, invites, confirmed_at').eq('org_id', club.id),
  ]);
  const checks = new Map(((checkRows ?? []) as (DetailsCheck & { person_id: string })[]).map((c) => [c.person_id, c]));
  const now = Date.now();
  const everyone = (peopleRows ?? []) as { id: string; first_name: string; email: string }[];
  const chosen = everyone.filter((p) => {
    const check = checks.get(p.id);
    if (check?.confirmed_at) return false;
    if (input.scope === 'one') return p.id === input.person_id;
    return input.scope === 'new' ? !check?.invited_at : canRemind(check, now);
  });
  if (chosen.length === 0) backWith(back, 'error', input.scope === 'one' ? 'They have already confirmed, or have no email address.' : 'There’s nobody to email right now.');

  const batch = chosen.slice(0, MAX_INVITES_PER_SEND);
  const reminder = input.scope === 'remind' || (input.scope === 'one' && Boolean(checks.get(batch[0]!.id)?.invited_at));
  const result = await inviteStaffToCheckDetails(club.name, batch, reminder ? 'reminder' : 'invite');
  if (!result.configured) backWith(back, 'error', 'Email isn’t set up on the hub yet, so nothing was sent.');

  if (result.sent.length > 0) {
    const { error } = await supabase.rpc('record_details_invites', { p_org: club.id, p_people: result.sent });
    if (error) backWith(back, 'error', `${result.sent.length} emailed, but that couldn’t be recorded: ${friendlyError(error)}`);
  }
  revalidatePath(back);

  const left = chosen.length - batch.length;
  const parts = [
    `${result.sent.length} ${result.sent.length === 1 ? 'person' : 'people'} emailed.`,
    result.failed > 0 ? `${result.failed} couldn’t be sent; they’re still in the list to try again.` : '',
    left > 0 ? `${left} more to go: press the button again.` : '',
  ].filter(Boolean);
  backWith(back, result.sent.length > 0 ? 'notice' : 'error', parts.join(' '));
}
