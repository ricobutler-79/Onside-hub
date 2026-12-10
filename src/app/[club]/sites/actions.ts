'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';

/** The club's own settings, used by Pulse, profit share and the rota. */
export async function saveSite(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/sites`);
  const input = parseForm(
    z.object({
      club: fields.slug,
      site_id: fields.uuid.optional(),
      name: z.string().min(2).max(80),
      kind: z.enum(['wraparound', 'school_coaching', 'holiday_club', 'other']),
      capacity_alerts: z.literal('on').optional(),
      alerts_note: z.string().max(300).optional(),
      active: z.literal('on').optional(),
      staff_contact_name: z.string().max(120).optional(),
      staff_contact_email: fields.email.optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club, role, finance, operations } = await requireMember(input.club);
  if (!finance && !operations) backWith(back, 'error', 'You don’t have permission to do that.');

  const values = {
    name: input.name,
    kind: input.kind,
    capacity_alerts: input.capacity_alerts === 'on',
    alerts_note: input.capacity_alerts === 'on' ? null : (input.alerts_note ?? null),
    is_active: input.site_id ? input.active === 'on' : true,
    // Who the school is emailed at about staff changes: HR and the owner only (the database refuses anyone else).
    ...(role === 'owner' || role === 'hr_manager'
      ? { staff_contact_name: input.staff_contact_name ?? null, staff_contact_email: input.staff_contact_email?.toLowerCase() ?? null }
      : {}),
  };
  const { error } = input.site_id
    ? await supabase.from('sites').update(values).eq('id', input.site_id).eq('org_id', club.id)
    : await supabase.from('sites').insert({ ...values, org_id: club.id });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(back, 'notice', 'Site saved.');
}
