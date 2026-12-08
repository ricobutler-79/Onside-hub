'use server';

// Sending contracts and policies for signature, countersigning and withdrawing
// them (HR managers and owners). The database fills in and fingerprints the
// document, and enforces who may sign what.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { HR_ROLES, requireMember } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { linkApplicantLogin, sendApplicantLink } from '@/lib/applicant-login';
import { STARTER_POLICIES, findPolicy, policyState } from '@/lib/starter-policies';

const personPath = (form: FormData) => pathFrom(form, (club, id) => `/${club}/people/${id('person_id')}`);
const requestPath = (form: FormData) =>
  pathFrom(form, (club, id) => `/${club}/people/${id('person_id')}/agreements/${id('request_id')}`);

export async function sendDocument(form: FormData) {
  const base = personPath(form);
  const back = base === '/' ? base : `${base}?tab=documents`;   // contracts live on the Documents tab
  const input = parseForm(
    z.object({
      club: fields.slug,
      person_id: fields.uuid,
      template_id: fields.uuid,
      application_id: fields.uuid.optional(),
    }).passthrough(),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  // Placeholder values arrive as field.<name>.
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    const match = /^field\.(\w{1,40})$/.exec(key);
    if (match && typeof value === 'string' && value.trim()) values[match[1]!] = value.trim().slice(0, 500);
  }

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const { data, error } = await supabase.rpc('send_document', {
    p_template: input.template_id,
    p_person: input.person_id,
    p_application: input.application_id ?? null,
    p_fields: values,
  });
  if (error) backWith(`${back}&send=${input.template_id}`, 'error', friendlyError(error));

  // Make sure they can sign: link a sign-in to their record if needed, and email them a link.
  const { data: person } = await supabase
    .from('people')
    .select('email')
    .eq('id', input.person_id)
    .eq('org_id', club.id)
    .maybeSingle();
  const email = (person?.email as string | null | undefined)?.toLowerCase();
  let notice = 'Sent. They can sign it in the Onside portal.';
  if (!email) {
    notice = 'Saved, but they have no email address, so they can’t sign yet. Add one and press Send again.';
  } else {
    try {
      await linkApplicantLogin(input.person_id, email);
      const sent = await sendApplicantLink(email);
      notice = sent === 'team-member'
        ? 'Sent. They’re on the team, so they can sign in as usual and open /apply to sign it.'
        : `Sent. ${email} has been emailed a link to sign it.`;
    } catch {
      notice = 'Sent, but the email couldn’t go out. They can request a link at /apply/sign-in.';
    }
  }
  redirect(`${base}/agreements/${data as string}?notice=${encodeURIComponent(notice)}`);
}

/**
 * Send every starter policy this person hasn't been sent yet (or has had withdrawn), in one go,
 * from their application page. Each one still goes through send_document; one email covers them all.
 */
export async function sendStarterPolicies(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);
  const input = parseForm(z.object({ club: fields.slug, person_id: fields.uuid, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, HR_ROLES);
  const [{ data: templates }, { data: requests }, { data: person }] = await Promise.all([
    supabase.from('document_templates').select('id, title, version')
      .eq('org_id', club.id).eq('kind', 'policy').eq('is_active', true),
    supabase.from('signature_requests').select('title, status').eq('org_id', club.id).eq('person_id', input.person_id),
    supabase.from('people').select('email').eq('id', input.person_id).eq('org_id', club.id).maybeSingle(),
  ]);
  const email = (person?.email as string | null | undefined)?.toLowerCase();
  if (!email) backWith(back, 'error', 'Add their email address first, so they can be sent the policies to sign.');

  const active = (templates ?? []) as { id: string; title: string; version: number }[];
  const already = (requests ?? []) as { title: string; status: string }[];
  let sent = 0;
  for (const name of STARTER_POLICIES) {
    const template = findPolicy(name, active);
    if (!template || policyState(name, true, already) !== 'ready') continue;
    const { error } = await supabase.rpc('send_document', {
      p_template: template.id, p_person: input.person_id, p_application: input.application_id, p_fields: {},
    });
    if (error) backWith(back, 'error', `${name}: ${friendlyError(error)}`);
    sent += 1;
  }
  if (sent === 0) backWith(back, 'notice', 'Nothing new to send.');

  let notice = `${sent} ${sent === 1 ? 'policy' : 'policies'} sent. ${email} has been emailed a link to sign.`;
  try {
    await linkApplicantLogin(input.person_id, email);
    const result = await sendApplicantLink(email);
    if (result === 'team-member') notice = `${sent} ${sent === 1 ? 'policy' : 'policies'} sent. They’re on the team, so they sign in as usual and open /apply.`;
  } catch {
    notice = `${sent} sent, but the email couldn’t go out. They can ask for a link at /apply/sign-in.`;
  }
  revalidatePath(back);
  backWith(back, 'notice', notice);
}

export async function countersignDocument(form: FormData) {
  const back = requestPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      person_id: fields.uuid,
      request_id: fields.uuid,
      full_name: z.string().min(3).max(120),
      intent: z.literal('on'),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Type your full name and confirm the statement.');

  const { supabase } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase.rpc('sign_document', {
    p_request: input.request_id,
    p_name: input.full_name,
    p_intent_accepted: true,
  });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Countersigned. The contract is complete.');
}

export async function voidDocument(form: FormData) {
  const back = requestPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, person_id: fields.uuid, request_id: fields.uuid, reason: z.string().min(5).max(500) }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Give a reason for withdrawing it.');

  const { supabase } = await requireMember(input.club, HR_ROLES);
  const { error } = await supabase.rpc('void_document', { p_request: input.request_id, p_reason: input.reason });
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(back.replace(/\?.*$/, ''));
  backWith(back, 'notice', 'Withdrawn. The record is kept for reference.');
}
