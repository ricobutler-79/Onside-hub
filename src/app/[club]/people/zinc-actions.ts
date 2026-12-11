'use server';

// Zinc background checks for a person. HR managers and owners only — the
// database enforces the same (screening_requests is HR-only).

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { env } from '@/lib/env';
import { sha256Hex } from '@/lib/files';
import type { Person } from '@/lib/types';
import {
  ZincError,
  cancelRequest,
  createRequest,
  fetchReportPdf,
  getZincCredentials,
  providerIdSchema,
  recordScreening,
  syncScreening,
} from '@/lib/zinc';
import { sendBlockedReason, zincIdentityClear, type ScreeningRow } from '@/lib/zinc-labels';

const personPath = (form: FormData) => {
  const path = pathFrom(form, (club, id) => `/${club}/people/${id('person_id')}`);
  return path === '/' ? path : `${path}?tab=checks`;
};
const zincMessage = (error: unknown) =>
  error instanceof ZincError ? error.message : 'Something went wrong talking to Zinc. Please try again.';

async function loadScreening(form: FormData) {
  const back = personPath(form);
  const input = parseForm(z.object({ club: fields.slug, person_id: fields.uuid, screening_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const member = await requireMember(input.club, HR_ROLES);
  const { data } = await member.supabase
    .from('screening_requests')
    .select('*')
    .eq('id', input.screening_id)
    .eq('org_id', member.club.id)
    .eq('person_id', input.person_id)
    .maybeSingle();
  if (!data) backWith(back, 'error', 'Background check not found.');
  return { ...member, back, input, screening: data as ScreeningRow };
}

export async function sendBackgroundCheck(form: FormData) {
  return sendCheck(form, false);
}

/** A renewal needs two deliberate steps: the tick box and typing RENEW. It is only allowed once the last check is due. */
export async function renewBackgroundCheck(form: FormData) {
  const back = personPath(form);
  const typed = z.object({ renew_word: z.string().trim().toUpperCase().pipe(z.literal('RENEW')) }).safeParse({
    renew_word: String(form.get('renew_word') ?? ''),
  });
  if (!typed.success) backWith(back, 'error', 'Type RENEW in the box to confirm. Nothing was sent.');
  return sendCheck(form, true);
}

async function sendCheck(form: FormData, renewal: boolean) {
  const back = personPath(form);
  const input = parseForm(z.object({ club: fields.slug, person_id: fields.uuid, confirm: z.literal('yes') }), form);
  if (typeof input === 'string') backWith(back, 'error', 'Tick the box to confirm the candidate’s details are correct.');

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data: personRow } = await supabase
    .from('people')
    .select('id, first_name, last_name, email, phone')
    .eq('id', input.person_id)
    .eq('org_id', club.id)
    .maybeSingle();
  const person = personRow as Pick<Person, 'id' | 'first_name' | 'last_name' | 'email' | 'phone'> | null;
  if (!person) backWith(back, 'error', 'Person not found.');
  if (!person.email) backWith(back, 'error', 'Add the candidate’s email address first. Zinc emails them a link.');

  // One check per person: never send another while one is sent, in progress or finished (it would email them and
  // charge again). The only exception is a deliberate renewal once the last check is due.
  const { data: existing } = await supabase
    .from('screening_requests')
    .select('status, dbs_issued_on, requested_at')
    .eq('person_id', person.id)
    .eq('org_id', club.id);
  const blocked = sendBlockedReason((existing ?? []) as Parameters<typeof sendBlockedReason>[0], renewal);
  if (blocked) backWith(back, 'error', `${blocked} Nothing was charged.`);

  let credentials;
  try {
    credentials = await getZincCredentials(club.id);
  } catch (error) {
    backWith(back, 'error', zincMessage(error));
  }
  if (!credentials?.packageId || !credentials.packageName) {
    backWith(back, 'error', 'Zinc isn’t set up yet. The club owner can connect it in Team & access.');
  }

  // Claim first, so two clicks (or two tabs) can't send two requests.
  const { data: claim, error: claimError } = await supabase
    .from('screening_requests')
    .insert({
      org_id: club.id,
      person_id: person.id,
      package_id: credentials.packageId,
      package_name: credentials.packageName,
    })
    .select('id')
    .single();
  if (claimError) {
    backWith(back, 'error', claimError.code === '23505'
      ? 'There’s already a background check in progress for this person.'
      : friendlyError(claimError));
  }

  let providerId: string;
  try {
    providerId = await createRequest(credentials.apiKey, {
      packageId: credentials.packageId,
      email: person.email,
      firstName: person.first_name,
      lastName: person.last_name,
      phone: person.phone,
      callbackUrl: `${env.siteUrl}/api/zinc/webhook/${claim.id}`,
    });
  } catch (error) {
    // Only withdraw the claim when Zinc definitely didn't create anything.
    if (error instanceof ZincError && error.definite) {
      await supabase.from('screening_requests').delete().eq('id', claim.id);
    }
    backWith(back, 'error', zincMessage(error));
  }

  try {
    await recordScreening(claim.id, providerId, { status: 'pending', statusV2: 'requested' });
  } catch {
    backWith(back, 'error', 'Zinc accepted the request but Onside Hub couldn’t link it. Press Refresh shortly.');
  }

  // Show the DBS and right-to-work checks as requested (only if nothing has happened yet).
  await supabase
    .from('checks')
    .update({ status: 'requested', method: `Requested through Zinc (${credentials.packageName})`.slice(0, 200) })
    .eq('person_id', person.id)
    .in('type', ['dbs', 'barred_list', 'right_to_work'])
    .eq('status', 'pending');

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', `Zinc has emailed ${person.email} to start their ${renewal ? 'renewal ' : ''}checks.`);
}

/**
 * Attach a check that was already started in Zinc (for example from the old hub) to this person. Nothing is
 * taken on trust: the hub asks Zinc for the check itself and saves what Zinc says, exactly as Refresh does.
 * HR still reviews the report before any check is recorded as verified.
 */
export async function attachExistingCheck(form: FormData) {
  const back = personPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, person_id: fields.uuid, zinc_id: z.string().trim().pipe(providerIdSchema), confirm: z.literal('yes') }),
    form,
  );
  if (typeof input === 'string') {
    backWith(back, 'error', 'Paste the 32-character Zinc check ID and tick the box to say it is this person’s check.');
  }

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data: personRow } = await supabase
    .from('people')
    .select('id, email')
    .eq('id', input.person_id)
    .eq('org_id', club.id)
    .maybeSingle();
  const person = personRow as Pick<Person, 'id' | 'email'> | null;
  if (!person) backWith(back, 'error', 'Person not found.');

  let credentials;
  try {
    credentials = await getZincCredentials(club.id);
  } catch (error) {
    backWith(back, 'error', zincMessage(error));
  }
  if (!credentials?.packageId) {
    backWith(back, 'error', 'Zinc isn’t set up yet. The club owner can connect it and choose a package in Team & access.');
  }

  const { data: claim, error: claimError } = await supabase
    .from('screening_requests')
    .insert({
      org_id: club.id,
      person_id: person.id,
      package_id: credentials.packageId,
      package_name: 'Existing Zinc check',
    })
    .select('id')
    .single();
  if (claimError) {
    backWith(back, 'error', claimError.code === '23505'
      ? 'There’s already a background check in progress for this person.'
      : friendlyError(claimError));
  }

  try {
    await syncScreening(claim.id, club.id, input.zinc_id, { email: person.email });
  } catch (error) {
    // Nothing was linked to Zinc, so the placeholder can be withdrawn.
    await supabase.from('screening_requests').delete().eq('id', claim.id);
    backWith(back, 'error', error instanceof ZincError && !error.definite
      ? 'Zinc couldn’t find that check in this Zinc account. Check the ID, or try again shortly.'
      : zincMessage(error));
  }

  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'The Zinc check is attached. Open the report in Zinc to check the details before you record anything.');
}

export async function refreshBackgroundCheck(form: FormData) {
  const { club, back, screening } = await loadScreening(form);
  if (!screening.provider_request_id) backWith(back, 'error', 'Zinc never confirmed this request. Check in Zinc, then cancel it here.');
  try {
    await syncScreening(screening.id, club.id, screening.provider_request_id);
  } catch (error) {
    backWith(back, 'error', zincMessage(error));
  }
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Updated from Zinc.');
}

export async function cancelBackgroundCheck(form: FormData) {
  const { supabase, club, back, screening } = await loadScreening(form);

  if (!screening.provider_request_id) {
    // Zinc never confirmed it, so there's nothing to cancel there.
    const { error } = await supabase.from('screening_requests').delete().eq('id', screening.id);
    if (error) backWith(back, 'error', friendlyError(error));
    revalidatePath(back.replace(/\?.*$/, ''));
    backWith(back, 'notice', 'Request removed.');
  }

  try {
    const credentials = await getZincCredentials(club.id);
    if (!credentials) throw new ZincError('Zinc isn’t connected for this club.');
    await cancelRequest(credentials.apiKey, screening.provider_request_id);
    await recordScreening(screening.id, screening.provider_request_id, { status: 'cancelled', statusV2: 'cancelled' });
  } catch (error) {
    backWith(back, 'error', zincMessage(error));
  }
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Background check cancelled in Zinc.');
}

/** Saves Zinc's PDF report to the person's documents (HR-only document type). */
export async function saveZincReport(form: FormData) {
  const { supabase, club, back, screening, input } = await loadScreening(form);
  if (!screening.provider_request_id) backWith(back, 'error', 'There’s no Zinc report for this request.');

  let pdf: Uint8Array<ArrayBuffer>;
  try {
    const credentials = await getZincCredentials(club.id);
    if (!credentials) throw new ZincError('Zinc isn’t connected for this club.');
    pdf = await fetchReportPdf(credentials.apiKey, screening.provider_request_id);
  } catch (error) {
    backWith(back, 'error', zincMessage(error));
  }
  if (pdf.byteLength > 10 * 1024 * 1024) backWith(back, 'error', 'The Zinc report is over 10 MB. Download it from Zinc instead.');

  // Saved once: the same report is never stored again, and a request has one saved report.
  const fingerprint = await sha256Hex(pdf);
  const { data: already } = await supabase.from('documents').select('id, sha256, uploaded_at')
    .eq('org_id', club.id).eq('person_id', input.person_id).eq('kind', 'screening_report');
  const saved = ((already ?? []) as { id: string; sha256: string | null; uploaded_at: string }[])
    .some((d) => d.sha256 === fingerprint || Date.parse(d.uploaded_at) >= Date.parse(screening.requested_at));
  if (saved) backWith(back, 'notice', 'Zinc evidence is already saved in their documents.');

  const path = `${club.id}/${input.person_id}/${crypto.randomUUID()}`;
  const storage = supabase.storage.from('people-documents');
  const upload = await storage.upload(path, pdf, { contentType: 'application/pdf', upsert: false });
  if (upload.error) backWith(back, 'error', 'The report couldn’t be saved. Please try again.');

  const { error } = await supabase.from('documents').insert({
    org_id: club.id,
    person_id: input.person_id,
    kind: 'screening_report',
    storage_path: path,
    file_name: `Zinc report ${new Date().toISOString().slice(0, 10)}.pdf`,
    mime_type: 'application/pdf',
    size_bytes: pdf.byteLength,
    sha256: fingerprint,
  });
  if (error) {
    await storage.remove([path]);
    backWith(back, 'error', friendlyError(error));
  }
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Zinc evidence saved to their documents.');
}

/**
 * HR has reviewed Zinc's result and records the DBS check with the certificate
 * details Zinc returned. This is a deliberate HR decision, not automatic.
 */
export async function recordDbsFromZinc(form: FormData) {
  const { supabase, club, back, screening, input } = await loadScreening(form);
  if (!screening.dbs_certificate_number || !screening.dbs_issued_on) {
    backWith(back, 'error', 'Zinc hasn’t returned DBS certificate details for this request.');
  }
  if (screening.result === 'consider') {
    backWith(back, 'error', 'Zinc flagged this result for consideration. Review the report and record the check yourself.');
  }

  const { error } = await supabase
    .from('checks')
    .update({
      status: 'verified',
      checked_on: screening.dbs_issued_on,
      reference: screening.dbs_certificate_number,
      method: `${screening.dbs_level ? `${screening.dbs_level[0]!.toUpperCase()}${screening.dbs_level.slice(1)} ` : ''}DBS returned through Zinc and reviewed by HR`,
    })
    .eq('person_id', input.person_id)
    .eq('org_id', club.id)
    .eq('type', 'dbs');
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'DBS check recorded from Zinc. Remember the children’s barred list check if it was part of the package.');
}

/**
 * HR has reviewed Zinc's right to work result and records the check. Offered only when Zinc returned that
 * check clear; like the DBS button it is a deliberate HR decision, never automatic, and the database
 * (app.guard_check) still only lets an HR manager or owner verify.
 */
export async function recordRightToWorkFromZinc(form: FormData) {
  const { supabase, club, back, screening, input } = await loadScreening(form);
  const returned = screening.checks.filter((c) => c.type === 'right-to-work-check');
  if (screening.status === 'cancelled' || returned.length !== 1 || returned[0]!.status !== 'clear') {
    backWith(back, 'error', 'Zinc hasn’t returned a clear right to work check for this request. Review the report and record the check yourself.');
  }

  // The day HR reviewed and recorded it (UK date).
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const { data, error } = await supabase
    .from('checks')
    .update({
      status: 'verified',
      checked_on: today,
      method: 'Right to work returned clear through Zinc and reviewed by HR',
    })
    .eq('person_id', input.person_id)
    .eq('org_id', club.id)
    .eq('type', 'right_to_work')
    .neq('status', 'verified')
    .select('id');
  if (error) backWith(back, 'error', friendlyError(error));
  if (!data?.length) backWith(back, 'error', 'The right to work check is already recorded as verified.');
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Right to work check recorded from Zinc.');
}

/** HR has read the Zinc report and confirms the identity documents Zinc verified. Never automatic. */
export async function recordIdentityFromZinc(form: FormData) {
  const { supabase, club, back, screening, input } = await loadScreening(form);
  if (screening.status === 'cancelled' || !zincIdentityClear(screening.checks)) {
    backWith(back, 'error', 'Zinc hasn’t returned a clear identity result for this request. Review the report and record the check yourself.');
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
  const { data, error } = await supabase
    .from('checks')
    .update({ status: 'verified', checked_on: today, method: 'Identity verified through Zinc and reviewed by HR' })
    .eq('person_id', input.person_id)
    .eq('org_id', club.id)
    .eq('type', 'identity')
    .neq('status', 'verified')
    .select('id');
  if (error) backWith(back, 'error', friendlyError(error));
  if (!data?.length) backWith(back, 'error', 'The identity check is already recorded as verified.');
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Identity check recorded from Zinc.');
}
