'use server';

// Zinc dashboard: refresh one check, or every check still open. HR managers and owners only.
// Each refresh asks Zinc for the check and saves what Zinc says (the same as the Refresh button on a person's record).

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, parseForm, pathFrom } from '@/lib/actions';
import { ZincError, syncScreening } from '@/lib/zinc';

const dashboardPath = (form: FormData) => pathFrom(form, (club) => `/${club}/zinc`);
const message = (error: unknown) =>
  error instanceof ZincError ? error.message : 'Something went wrong talking to Zinc. Please try again.';

export async function refreshZincCheck(form: FormData) {
  const back = dashboardPath(form);
  const input = parseForm(z.object({ club: fields.slug, screening_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data } = await supabase
    .from('screening_requests')
    .select('id, provider_request_id')
    .eq('id', input.screening_id)
    .eq('org_id', club.id)
    .maybeSingle();
  const row = data as { id: string; provider_request_id: string | null } | null;
  if (!row?.provider_request_id) backWith(back, 'error', 'Zinc never confirmed that request.');
  try {
    await syncScreening(row.id, club.id, row.provider_request_id);
  } catch (error) {
    backWith(back, 'error', message(error));
  }
  revalidatePath(back);
  backWith(back, 'notice', 'Updated from Zinc.');
}

/** Refresh every check that hasn't finished. One slow or failing check doesn't stop the others. */
export async function refreshOpenZincChecks(form: FormData) {
  const back = dashboardPath(form);
  const input = parseForm(z.object({ club: fields.slug }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data } = await supabase
    .from('screening_requests')
    .select('id, provider_request_id, status')
    .eq('org_id', club.id)
    .not('provider_request_id', 'is', null)
    .order('requested_at', { ascending: false })
    .limit(60);
  const open = ((data ?? []) as { id: string; provider_request_id: string; status: string | null }[])
    .filter((r) => !['completed', 'reviewed', 'cancelled'].includes(r.status ?? 'pending'));

  let updated = 0;
  let failed = 0;
  for (const row of open) {
    try {
      await syncScreening(row.id, club.id, row.provider_request_id);
      updated += 1;
    } catch {
      failed += 1;
    }
  }
  revalidatePath(back);
  if (open.length === 0) backWith(back, 'notice', 'Nothing is waiting: every check has finished.');
  backWith(back, failed ? 'error' : 'notice',
    `${updated} check${updated === 1 ? '' : 's'} updated from Zinc.${failed ? ` ${failed} couldn’t be reached: try again shortly.` : ''}`);
}
