import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { linkApplicantLogin } from '@/lib/applicant-login';
import { brandedEmail } from '@/lib/branded-email';
import { sendEmails } from '@/lib/email';
import { env } from '@/lib/env';

type Invitee = { id: string; first_name: string; email: string };

const DETAILS_PAGE = '/apply/details';

/**
 * Emails current staff an Onside-branded invitation to sign in to the portal and check their
 * details. Each person gets a portal sign-in linked to their record (created if needed) and a
 * one-time button straight to the page. Team members who sign in to the hub are never sent a
 * link: their button goes to the hub's own sign-in, which sends them a code.
 *
 * Call only after requireMember() has proved the caller is an HR manager or owner, with people
 * read under that caller's own permissions. Returns the ids of the people an email went to.
 */
export async function inviteStaffToCheckDetails(
  clubName: string,
  people: Invitee[],
  kind: 'invite' | 'reminder',
): Promise<{ sent: string[]; failed: number; configured: boolean }> {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return { sent: [], failed: people.length, configured: false };

  const admin = createAdminClient();
  const ready: { id: string; message: { to: string; subject: string; html: string } }[] = [];
  let failed = 0;

  const prepare = async (person: Invitee) => {
    const email = person.email.toLowerCase();
    try {
      const { data: isTeam, error } = await admin.rpc('is_team_email', { p_email: email });
      if (error) throw new Error('lookup failed');
      await linkApplicantLogin(person.id, email);
      let url = `${env.siteUrl}/sign-in?as=staff&next=${encodeURIComponent(DETAILS_PAGE)}`;
      if (!isTeam) {
        const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
        const token = link?.properties?.hashed_token;
        if (!token) throw new Error('no link');
        url = `${env.siteUrl}/auth/confirm?token_hash=${encodeURIComponent(token)}&type=email&next=${encodeURIComponent(DETAILS_PAGE)}`;
      }
      ready.push({ id: person.id, message: { to: email, ...invitation(person.first_name, clubName, url, Boolean(isTeam), kind) } });
    } catch {
      failed += 1; // never log who: personal data
    }
  };

  // A few at a time: quick enough for the whole team, gentle on the sign-in service.
  const queue = [...people];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await prepare(next);
  }));

  const accepted = await sendEmails(ready.map((r) => r.message));
  return { sent: ready.slice(0, accepted).map((r) => r.id), failed: failed + (ready.length - accepted), configured: true };
}

function invitation(firstName: string, clubName: string, url: string, team: boolean, kind: 'invite' | 'reminder') {
  // Shown without "https://" so it is easy to read and type; mail apps still make it a link.
  const signInPage = `${env.siteUrl.replace(/^https?:\/\//, '')}${team ? '/sign-in' : '/apply/sign-in'}`;
  return {
    subject: kind === 'invite' ? `${clubName}: please check your details` : `A quick reminder from ${clubName}`,
    html: brandedEmail({
      heading: kind === 'invite' ? `Hi ${firstName}, your Onside portal is ready` : `Nearly there, ${firstName}`,
      paragraphs: [
        kind === 'invite'
          ? `We’re moving ${clubName} onto the Onside Hub. Before we launch, please take two minutes to check the details we hold for you are right.`
          : `We still need you to check the details we hold for you at ${clubName}. It takes two minutes on your phone.`,
      ],
      steps: [
        'Tap the button below. There’s no password to set up.',
        'Check your phone number, date of birth, address and emergency contact, and correct anything that’s wrong.',
        'Tap “Confirm my details”. That’s it.',
      ],
      button: { label: 'Check my details', url },
      after: {
        heading: 'Coming back later',
        paragraphs: [
          team
            ? `Go to ${signInPage}, choose “On-site staff” and enter this email address. We’ll email you a code to type in, so there’s no password to remember.`
            : `The button above works once, for about an hour. After that, go to ${signInPage} and enter this email address. We’ll email you a new sign-in button each time, so there’s no password to remember.`,
          'Your Onside portal is also where you’ll find your rota, annual leave, pay and Onside ID as we switch each one on. It’s worth saving the page to your phone’s home screen.',
        ],
      },
      footnote: 'Is this the wrong email address for you? Tell your manager and we’ll change it. If you weren’t expecting this, you can ignore it.',
      footer: 'Onside Coaching · Your details are only seen by you and the people who manage HR.',
    }),
  };
}
