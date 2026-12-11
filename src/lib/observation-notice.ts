import 'server-only';
import { brandedEmail } from '@/lib/branded-email';
import { sendEmail } from '@/lib/email';
import { env } from '@/lib/env';

/**
 * Tells a member of staff there is something for them on the Onside portal: a self-assessment to
 * fill in before an observation, or an observation that has been shared with them. The email says
 * nothing about the observation itself (no scores, no notes) and carries no sign-in link: the button
 * goes to the portal page, which asks them to sign in the usual way.
 *
 * Call only after requireMember() has proved the caller is an HR manager or owner. Never blocks:
 * returns false when there is no address or the email could not be sent.
 */
export async function sendObservationNotice(
  kind: 'planned' | 'shared',
  person: { first_name: string; email: string | null },
  clubName: string,
): Promise<boolean> {
  if (!person.email) return false;
  const url = `${env.siteUrl}/apply/observations`;
  const planned = kind === 'planned';
  try {
    return await sendEmail({
      to: person.email.toLowerCase(),
      subject: planned ? `${clubName}: a quick self-assessment before your observation` : `${clubName}: your observation is ready to read`,
      html: brandedEmail({
        heading: planned ? `Hi ${person.first_name}, you have an observation coming up` : `Hi ${person.first_name}, your observation is ready`,
        paragraphs: planned
          ? [
              'Someone from Onside will be coming to watch you deliver a session. It’s a two-way exercise, there to help you keep getting better.',
              'Before then, please take two minutes to tell us what you see as your strengths and the one thing you’d most like to get better at.',
            ]
          : [
              'Your observer has shared what they saw: what went well, a score for each standard and the next steps you agreed.',
              'Please have a read, add your own thoughts and tick that you’ve read it.',
            ],
        button: { label: planned ? 'Fill in my self-assessment' : 'Read my observation', url },
        footer: `${clubName} · Only you and the people who manage HR can see your observations.`,
      }),
    });
  } catch {
    return false; // never log who: personal data
  }
}
