import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { brandedEmail } from '@/lib/branded-email';
import { sendEmail } from '@/lib/email';

/**
 * Asks the club's training contact to set a candidate up on the training portal (SSCPD) for
 * KCSIE and Allergies and Anaphylaxis. Sent automatically when HR accepts an application form,
 * and again on request. The email carries only the candidate's name, email and role. Each one
 * sent is recorded in training_requests so the application shows when it was asked for.
 *
 * Uses the caller's own session throughout, so row level security decides what they may read.
 */
export type TrainingRequestResult = 'sent' | 'no-contact' | 'no-candidate-email' | 'failed';

export async function sendTrainingRequest(
  supabase: SupabaseClient,
  club: { id: string; name: string },
  applicationId: string,
): Promise<{ result: TrainingRequestResult; contactName: string | null }> {
  const [{ data: org }, { data: application }] = await Promise.all([
    supabase.from('organisations').select('training_contact_name, training_contact_email').eq('id', club.id).maybeSingle(),
    supabase
      .from('applications')
      .select('id, people ( first_name, last_name, email ), vacancies ( title )')
      .eq('org_id', club.id)
      .eq('id', applicationId)
      .maybeSingle(),
  ]);
  const contactEmail = (org?.training_contact_email as string | null) ?? null;
  const contactName = (org?.training_contact_name as string | null) ?? null;
  if (!contactEmail) return { result: 'no-contact', contactName };

  const row = application as unknown as {
    people: { first_name: string; last_name: string; email: string | null } | null;
    vacancies: { title: string } | null;
  } | null;
  const person = row?.people;
  if (!person?.email) return { result: 'no-candidate-email', contactName };

  const fullName = `${person.first_name} ${person.last_name}`;
  const sent = await sendEmail({
    to: contactEmail,
    subject: `New starter to set up on SSCPD: ${fullName}`,
    html: brandedEmail({
      heading: `Please set ${person.first_name} up on SSCPD`,
      paragraphs: [
        `${contactName ? `Hi ${contactName.split(' ')[0]}, ` : ''}${fullName} is joining ${club.name} and needs an SSCPD Training account so they can complete their training before they start.`,
      ],
      facts: [
        ['Name', fullName],
        ['Email', person.email],
        ...(row?.vacancies?.title ? ([['Role', row.vacancies.title]] as [string, string][]) : []),
      ],
      steps: [
        'Create their SSCPD Training account with the email address above.',
        'Assign KCSIE (Keeping Children Safe in Education).',
        'Assign Allergies and Anaphylaxis.',
      ],
      footnote: 'They can’t be cleared to start until both courses are complete and recorded on Onside Hub. This email was sent automatically when their application was accepted.',
    }),
  });
  if (!sent) return { result: 'failed', contactName };

  await supabase.from('training_requests').insert({ org_id: club.id, application_id: applicationId, sent_to: contactEmail });
  return { result: 'sent', contactName };
}
