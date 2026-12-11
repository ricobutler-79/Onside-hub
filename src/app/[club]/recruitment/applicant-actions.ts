'use server';

// Staff actions for the applicant portal: invite, resend the sign-in link, and
// accept or send back a submitted form.

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ADMIN_ROLES, HR_ROLES, isHr, requireMember } from '@/lib/auth';
import { standards } from '@/lib/observation';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { linkApplicantLogin, sendApplicantLink, sendApplicantReminder } from '@/lib/applicant-login';
import { inviteToApply } from '@/lib/invite-applicant';
import { NUDGE_GAP_HOURS, canNudge, isStuck, nextMove, type JourneyRow } from '@/lib/journey';
import { loadMissingItems } from '@/lib/missing-items-data';
import { sendTrainingRequest } from '@/lib/training-request';
import { refereeKindLabels, type ApplicationAnswers, type RefereeKind } from '@/lib/application-form';

const applicationPath = (form: FormData) =>
  pathFrom(form, (club, id) => `/${club}/recruitment/${id('application_id')}`);

export async function inviteApplicant(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const outcome = await inviteToApply(supabase, club, input.application_id);
  revalidatePath(back);
  backWith(back, outcome.ok ? 'notice' : 'error', outcome.message);
}

export async function resendApplicantLink(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data } = await supabase
    .from('applications')
    .select('people ( email )')
    .eq('id', input.application_id)
    .eq('org_id', club.id)
    .maybeSingle();
  const email = (data as { people: { email: string | null } } | null)?.people.email?.toLowerCase();
  if (!email) backWith(back, 'error', 'The applicant has no email address.');

  try {
    await sendApplicantLink(email);
  } catch {
    backWith(back, 'error', 'The email couldn’t be sent. Please try again in a minute.');
  }
  backWith(back, 'notice', `A new sign-in link was emailed to ${email}.`);
}

export async function reviewApplicationForm(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      form_id: fields.uuid,
      decision: z.enum(['accept', 'changes']),
      review_note: z.string().max(2000).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data: updated, error } = await supabase
    .from('application_forms')
    .update({
      status: input.decision === 'accept' ? 'accepted' : 'changes_requested',
      review_note: input.review_note ?? null,
    })
    .eq('id', input.form_id)
    .eq('org_id', club.id)
    .select('data')
    .single();
  if (error) backWith(back, 'error', friendlyError(error));

  if (input.decision === 'changes') {
    revalidatePath(back);
    backWith(back, 'notice', 'Sent back to the applicant with your note. They’ll see it when they sign in.');
  }

  // Accepted: tick "Review the completed application" and add the referees they gave.
  await supabase
    .from('application_tasks')
    .update({ status: 'done' })
    .eq('application_id', input.application_id)
    .eq('key', 'application_received');

  const { count } = await supabase
    .from('referee_requests')
    .select('id', { count: 'exact', head: true })
    .eq('application_id', input.application_id);
  const referees = ((updated.data as ApplicationAnswers).referees ?? []).filter((r) => r.name && r.email);
  if (!count && referees.length) {
    await supabase.from('referee_requests').insert(
      referees.map((r) => ({
        org_id: club.id,
        application_id: input.application_id,
        referee_name: r.name,
        referee_email: r.email,
        referee_org: r.organisation || null,
        relationship: [r.kind && r.kind in refereeKindLabels ? refereeKindLabels[r.kind as RefereeKind] : null, r.relationship].filter(Boolean).join(' · ').slice(0, 120) || null,
      })),
    );
  }

  // Ask the training contact to set them up on the training portal. Never holds up the accept.
  let training = '';
  try {
    const { result, contactName } = await sendTrainingRequest(supabase, club, input.application_id);
    if (result === 'sent') training = ` ${contactName ?? 'The training contact'} has been emailed to set them up on SSCPD.`;
    else if (result === 'failed') training = ' The SSCPD set-up email didn’t send; use “Send again” below.';
  } catch {
    training = ' The SSCPD set-up email didn’t send; use “Send again” below.';
  }

  revalidatePath(back);
  backWith(back, 'notice', (referees.length && !count
    ? 'Application accepted. Their referees have been added — send the requests when you’re ready.'
    : 'Application accepted.') + training);
}

/** HR's decision on a file the applicant sent: accept it, or send it back saying what's needed. */
export async function reviewApplicantFile(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(
    z.object({
      club: fields.slug,
      application_id: fields.uuid,
      document_id: fields.uuid,
      decision: z.enum(['accepted', 'returned']),
      note: z.string().max(500).optional(),
    }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase } = await requireMember(input.club, ADMIN_ROLES);
  const { error } = await supabase.rpc('review_applicant_file', {
    p_document: input.document_id,
    p_decision: input.decision,
    p_note: input.note ?? null,
  });
  if (error) backWith(back, 'error', friendlyError(error));

  revalidatePath(back);
  backWith(back, 'notice', input.decision === 'accepted'
    ? 'File accepted. The applicant will see that on their page.'
    : 'Sent back. The applicant will see your note and can send a new copy.');
}

type NudgeTarget = { id: string; people: { first_name: string; email: string | null } };

/**
 * Remind applicants who are holding things up. With an application_id: that one person.
 * Without: everyone who is stuck. Nobody gets more than one reminder a day, and only
 * people we are actually waiting on are emailed.
 */
export async function nudgeApplicants(form: FormData) {
  const back = pathFrom(form, (club) => `/${club}/recruitment`);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid.optional() }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data: journey, error } = await supabase.rpc('recruitment_journey', { p_org: club.id });
  if (error) backWith(back, 'error', friendlyError(error));

  const now = Date.now();
  const due = ((journey ?? []) as JourneyRow[]).filter((row) =>
    row.outcome === 'active' && nextMove(row)?.who === 'them' && canNudge(row, now)
    && (input.application_id ? row.application_id === input.application_id : isStuck(row, now)));
  if (due.length === 0) {
    backWith(back, 'notice', input.application_id
      ? 'No reminder sent: they’ve had one in the last day, or it’s our move.'
      : 'Nobody needs a reminder right now.');
  }

  const { data: people } = await supabase
    .from('applications')
    .select('id, people ( first_name, email )')
    .eq('org_id', club.id)
    .in('id', due.map((row) => row.application_id));
  const targets = new Map(((people ?? []) as unknown as NudgeTarget[]).map((a) => [a.id, a.people]));

  let sent = 0;
  for (const row of due.slice(0, 25)) {
    const person = targets.get(row.application_id);
    const email = person?.email?.toLowerCase();
    const todo = nextMove(row)?.text;
    if (!person || !email || !todo) continue;
    try {
      const result = await sendApplicantReminder(email, { firstName: person.first_name, clubName: club.name, todo: `${todo}.` });
      if (result !== 'sent') continue;
    } catch {
      continue;
    }
    await supabase.from('applicant_nudges').insert({ org_id: club.id, application_id: row.application_id });
    sent += 1;
  }

  revalidatePath(back);
  backWith(back, sent ? 'notice' : 'error', sent
    ? `${sent} reminder${sent === 1 ? '' : 's'} sent.`
    : 'The reminder couldn’t be sent. Check the email settings and try again.');
}

/**
 * Ask one candidate for everything still missing, in one email. The list is worked out again here
 * from what the hub holds; the form only says which items HR ticked, so nothing else can be asked for.
 * Same once-a-day limit as the reminders.
 */
export async function requestMissingItems(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({
    club: fields.slug,
    application_id: fields.uuid,
    note: z.string().trim().max(400).optional(),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const chosen = form.getAll('item').map(String);

  const { supabase, club, role } = await requireMember(input.club, ADMIN_ROLES);
  const hr = isHr(role);
  const { data: app } = await supabase
    .from('applications')
    .select('id, outcome, people ( id, first_name, email )')
    .eq('org_id', club.id)
    .eq('id', input.application_id)
    .maybeSingle();
  const application = app as unknown as { id: string; outcome: string; people: { id: string; first_name: string; email: string | null } } | null;
  if (!application) backWith(back, 'error', 'Application not found.');
  const person = application.people;
  if (!person.email) backWith(back, 'error', 'They have no email address on their record, so there is nothing to send.');

  const { data: lastNudge } = await supabase.from('applicant_nudges').select('sent_at')
    .eq('application_id', application.id).order('sent_at', { ascending: false }).limit(1).maybeSingle();
  const last = (lastNudge as { sent_at: string } | null)?.sent_at;
  if (last && Date.now() - Date.parse(last) < NUDGE_GAP_HOURS * 3_600_000) {
    backWith(back, 'error', 'They were sent a request or reminder in the last day. Try again tomorrow.');
  }

  const items = await loadMissingItems(supabase, club.id, application.id, person.id, hr);
  const asked = items.filter((i) => chosen.includes(i.key));
  if (asked.length === 0) backWith(back, 'error', 'Tick at least one thing to ask for.');

  let result: Awaited<ReturnType<typeof sendApplicantReminder>>;
  try {
    // Candidates from the old hub may have no login yet: give them one, so the button opens their own page.
    await linkApplicantLogin(person.id, person.email.toLowerCase());
    result = await sendApplicantReminder(person.email.toLowerCase(), {
      next: '/apply',
      firstName: person.first_name,
      clubName: club.name,
      todo: asked.map((i) => `${i.text}.`),
      note: input.note || null,
    });
  } catch {
    backWith(back, 'error', 'The email couldn’t be sent. Check the email settings and try again.');
  }
  if (result !== 'sent') backWith(back, 'error', 'That email belongs to a team member, so no request was sent.');
  await supabase.from('applicant_nudges').insert({ org_id: club.id, application_id: application.id, items: asked.map((i) => i.text) });
  revalidatePath(back);
  backWith(back, 'notice', `Asked ${person.first_name} for ${asked.length} thing${asked.length === 1 ? '' : 's'}.`);
}

/**
 * Their application form was completed outside the hub (the old hub, or on paper): mark the "send the
 * application form" step done so it stops being asked for, or undo that. Only when there's no form here.
 */
export async function setFormDoneElsewhere(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid, done: z.enum(['yes', 'no']) }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  const { data: existing } = await supabase.from('application_forms').select('id')
    .eq('org_id', club.id).eq('application_id', input.application_id).maybeSingle();
  if (existing) backWith(back, 'error', 'They already have an application form here.');

  const { data, error } = await supabase
    .from('application_tasks')
    .update({ status: input.done === 'yes' ? 'not_applicable' : 'todo', result: 'pending' })
    .eq('org_id', club.id)
    .eq('application_id', input.application_id)
    .eq('key', 'application_pack')
    .select('id');
  if (error) backWith(back, 'error', friendlyError(error));
  if (!data?.length) backWith(back, 'error', 'Application not found.');
  revalidatePath(back);
  backWith(back, 'notice', input.done === 'yes'
    ? 'Marked as done. They won’t be asked for an application form.'
    : 'Undone. You can send them the application form.');
}

/** Email the training contact (again) to set this candidate up on the training portal. */
export async function requestTraining(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({ club: fields.slug, application_id: fields.uuid }), form);
  if (typeof input === 'string') backWith(back, 'error', input);

  const { supabase, club } = await requireMember(input.club, ADMIN_ROLES);
  let outcome: Awaited<ReturnType<typeof sendTrainingRequest>>;
  try {
    outcome = await sendTrainingRequest(supabase, club, input.application_id);
  } catch {
    backWith(back, 'error', 'The email couldn’t be sent. Please try again.');
  }
  revalidatePath(back);
  const who = outcome.contactName ?? 'The training contact';
  if (outcome.result === 'sent') backWith(back, 'notice', `${who} has been emailed to set them up on SSCPD.`);
  if (outcome.result === 'no-contact') backWith(back, 'error', 'No training contact is set. The owner can add one under Settings → Team & access → Training contact.');
  if (outcome.result === 'no-candidate-email') backWith(back, 'error', 'This applicant has no email address on their record, so there is nothing to send.');
  backWith(back, 'error', 'The email couldn’t be sent. Check the hub’s email settings and try again.');
}

/** Owner only: remove a candidate and everything held about them. The database refuses anyone else. */
export async function deleteCandidate(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(
    z.object({ club: fields.slug, application_id: fields.uuid, person_id: fields.uuid, confirm: z.literal('on') }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', 'Tick the box to confirm the deletion.');

  const { supabase, club, role } = await requireMember(input.club, ADMIN_ROLES);
  if (role !== 'owner') backWith(back, 'error', 'Only an owner can delete a candidate.');

  // The person must belong to this club and to this application: never trust the ids alone.
  const { data: application } = await supabase
    .from('applications')
    .select('id')
    .eq('id', input.application_id)
    .eq('person_id', input.person_id)
    .eq('org_id', club.id)
    .maybeSingle();
  if (!application) backWith(back, 'error', 'Candidate not found.');

  const { data: paths, error } = await supabase.rpc('delete_candidate', { p_person: input.person_id });
  if (error) backWith(back, 'error', error.code === '22023' ? error.message : friendlyError(error));

  // Their uploaded files go too. The records are already gone, so a failure here only leaves files to tidy.
  const files = (paths ?? []) as string[];
  if (files.length > 0) await supabase.storage.from('people-documents').remove(files);

  revalidatePath(`/${club.slug}/recruitment`);
  backWith(`/${club.slug}/recruitment`, 'notice', 'Candidate deleted, with their records and files.');
}

/**
 * Save the practical observation scorecard (HR and the owner only): a green, amber or red rating and a
 * note for each standard, an overall view and notes. One per application; saving again updates it.
 */
export async function saveObservation(form: FormData) {
  const back = applicationPath(form);
  const input = parseForm(z.object({
    club: fields.slug,
    application_id: fields.uuid,
    context: z.enum(['schools', 'wraparound']),
    observed_on: z.iso.date('Choose the date of the observation'),
    setting: z.string().trim().max(120).optional(),
    observer: z.string().trim().max(120).optional(),
    overall: z.enum(['suitable', 'support', 'not_suitable']).optional(),
    notes: z.string().trim().max(4000).optional(),
  }), form);
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireMember(input.club, HR_ROLES);

  const ratings: Record<string, { rag: string; note: string }> = {};
  for (const s of standards[input.context]) {
    const rag = String(form.get(`rag.${s.key}`) ?? '');
    const note = String(form.get(`note.${s.key}`) ?? '').trim().slice(0, 1000);
    if (rag === 'green' || rag === 'amber' || rag === 'red') ratings[s.key] = { rag, note };
    else if (note) ratings[s.key] = { rag: '', note };
  }

  const row = {
    org_id: club.id, application_id: input.application_id, context: input.context, observed_on: input.observed_on,
    setting: input.setting || null, observer: input.observer || null, ratings,
    overall: input.overall ?? null, notes: input.notes || null, updated_at: new Date().toISOString(),
  };
  const { data: existing } = await supabase.from('practical_observations').select('id')
    .eq('org_id', club.id).eq('application_id', input.application_id).maybeSingle();
  const { error } = existing
    ? await supabase.from('practical_observations').update(row).eq('id', (existing as { id: string }).id)
    : await supabase.from('practical_observations').insert(row);
  if (error) backWith(back, 'error', friendlyError(error));
  revalidatePath(applicationPath(form));
  backWith(back, 'notice', 'Observation saved.');
}
