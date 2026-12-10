import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { brandedEmail } from '@/lib/branded-email';
import { sendEmail } from '@/lib/email';
import { env } from '@/lib/env';

/**
 * Applicants and portal users sign in with a one-time link. Team members are never sent one
 * from here: owner, HR and recruiters use password + authenticator app, and other team members
 * ask for a code on the hub's own sign-in page (team-login.ts).
 *
 * With branded email set up, the hub sends the link itself: a button and nothing else, so
 * candidates never see the staff sign-in code. It first checks a login exists, because making
 * a link for an unknown address would otherwise create one. Without branded email it falls
 * back to Supabase's own sign-in email, which can't create a login either.
 */
export async function sendApplicantLink(email: string): Promise<'sent' | 'team-member'> {
  const admin = createAdminClient();
  const { data: isTeam, error } = await admin.rpc('is_team_email', { p_email: email });
  if (error) throw new Error('Could not check the email address');
  if (isTeam) return 'team-member';

  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const { data: known, error: lookupError } = await admin.rpc('login_exists', { p_email: email });
    if (!lookupError) {
      // Nobody invited this address: say nothing and send nothing.
      if (known !== true) return 'sent';
      const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
      const token = link?.properties?.hashed_token;
      if (token) {
        const sent = await sendEmail({
          to: email,
          subject: 'Your Onside sign-in link',
          html: brandedEmail({
            heading: 'Sign in to the Onside portal',
            paragraphs: ['Tap the button to carry on where you left off. There’s no password to remember.'],
            button: { label: 'Sign in to Onside', url: `${env.siteUrl}/auth/confirm?token_hash=${encodeURIComponent(token)}&type=email` },
            footnote: `This button works once and expires in one hour. Need another? Go to ${env.siteUrl}/apply/sign-in and enter this email address. If you didn’t ask for this, you can ignore it.`,
          }),
        });
        if (sent) return 'sent';
      }
    }
  }

  const anonymous = createClient(env.supabaseUrl, env.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: sendError } = await anonymous.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false }, // only invited applicants have a login
  });
  if (sendError) throw new Error('Could not send the sign-in link');
  return 'sent';
}

/**
 * First contact with a candidate: an Onside-branded invitation with a one-time button
 * into the portal. Falls back to the standard sign-in link email if branded email isn't
 * set up (RESEND_API_KEY / EMAIL_FROM) or can't be sent. Team members are never sent a link.
 */
export async function sendApplicantInvite(
  email: string,
  details: { firstName: string; clubName: string; roleTitle: string },
): Promise<'sent' | 'team-member'> {
  const admin = createAdminClient();
  const { data: isTeam, error } = await admin.rpc('is_team_email', { p_email: email });
  if (error) throw new Error('Could not check the email address');
  if (isTeam) return 'team-member';

  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const token = link?.properties?.hashed_token;
    if (token) {
      const sent = await sendEmail({
        to: email,
        subject: `Your application to ${details.clubName}`,
        html: brandedEmail({
          heading: `Welcome, ${details.firstName}`,
          paragraphs: [
            `Thank you for your interest in joining ${details.clubName} (${details.roleTitle}). Your application is ready for you to complete online.`,
          ],
          steps: [
            'Tell us about you: your details, experience, qualifications and referees. It takes about 15 minutes and you can save and come back.',
            'Send us your CV. Your ID and right to work are checked securely through Zinc later, so please don’t send them to us.',
            'We take up references and complete your safer-recruitment checks.',
            'Sign your documents online and get ready to start.',
          ],
          button: { label: 'Start your application', url: `${env.siteUrl}/auth/confirm?token_hash=${encodeURIComponent(token)}&type=email` },
          footnote: `This button works once and for a limited time. After that, go to ${env.siteUrl}/apply/sign-in and enter this email address to get a new link. If you weren’t expecting this, you can ignore it.`,
        }),
      });
      if (sent) return 'sent';
    }
  }
  return sendApplicantLink(email);
}

/**
 * A friendly reminder to an applicant who has gone quiet: what is left to do and a one-time
 * button back into the portal. Branded if email is set up, otherwise the standard sign-in
 * link email. Team members are never sent a link.
 */
export async function sendApplicantReminder(
  email: string,
  details: { firstName: string; clubName: string; todo: string | string[]; note?: string | null; next?: '/apply' },
): Promise<'sent' | 'team-member'> {
  const admin = createAdminClient();
  const { data: isTeam, error } = await admin.rpc('is_team_email', { p_email: email });
  if (error) throw new Error('Could not check the email address');
  if (isTeam) return 'team-member';

  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const token = link?.properties?.hashed_token;
    if (token) {
      const sent = await sendEmail({
        to: email,
        subject: `A quick reminder from ${details.clubName}`,
        html: brandedEmail({
          heading: `Nearly there, ${details.firstName}`,
          paragraphs: [
            `We’re looking forward to getting you started at ${details.clubName}. ${
              Array.isArray(details.todo) && details.todo.length > 1
                ? 'There are a few things we need from you before we can move on:'
                : 'There’s one thing we need from you before we can move on:'}`,
            ...(details.note ? [details.note] : []),
          ],
          steps: Array.isArray(details.todo) ? details.todo : [details.todo],
          button: { label: Array.isArray(details.todo) ? 'Open my page' : 'Pick up where you left off', url: `${env.siteUrl}/auth/confirm?token_hash=${encodeURIComponent(token)}&type=email${details.next ? `&next=${encodeURIComponent(details.next)}` : ''}` },
          footnote: `It only takes a few minutes and you can do it on your phone. This button works once; after that, go to ${env.siteUrl}/apply/sign-in for a new link. If you’ve changed your mind, just reply and let us know.`,
        }),
      });
      if (sent) return 'sent';
    }
  }
  return sendApplicantLink(email);
}

/**
 * First contact with a school contact: an Onside-branded invitation to see their site's profit
 * share statements, with a one-time button into the portal. Falls back to the standard sign-in
 * link if branded email isn't set up or can't be sent. Team members are never sent a link.
 */
export async function sendSchoolInvite(
  email: string,
  details: { name: string; clubName: string; siteName: string },
): Promise<'sent' | 'team-member'> {
  const admin = createAdminClient();
  const { data: isTeam, error } = await admin.rpc('is_team_email', { p_email: email });
  if (error) throw new Error('Could not check the email address');
  if (isTeam) return 'team-member';

  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const token = link?.properties?.hashed_token;
    if (token) {
      const sent = await sendEmail({
        to: email,
        subject: `Your ${details.siteName} profit share statements`,
        html: brandedEmail({
          heading: `Hello ${details.name}`,
          paragraphs: [
            `${details.clubName} has given you access to the profit share statements for ${details.siteName} in the Onside portal. You can see each month once it has been published.`,
          ],
          button: { label: 'Open the Onside portal', url: `${env.siteUrl}/auth/confirm?token_hash=${encodeURIComponent(token)}&type=email` },
          footnote: `This button works once and expires in one hour. Next time, go to ${env.siteUrl}/apply/sign-in and enter this email address for a new link. If this email is in your junk folder, please mark it as not junk. If you weren’t expecting it, you can ignore it.`,
        }),
      });
      if (sent) return 'sent';
    }
  }
  return sendApplicantLink(email);
}

/** Find or create the applicant's login and link it to their person record. */
export async function linkApplicantLogin(personId: string, email: string): Promise<void> {
  const admin = createAdminClient();
  const { data: existing } = await admin.rpc('user_id_for_email', { p_email: email });
  let userId = existing as string | null;
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw new Error('Could not create the applicant’s sign-in');
    userId = data.user.id;
  }
  const { error } = await admin.rpc('link_person_login', { p_person: personId, p_user: userId });
  if (error) throw new Error(error.message);
}

/**
 * Give a school contact a portal login (created if needed) and link it to the
 * contact. Call only after the contact row was inserted under the finance
 * user's own permissions. Team members keep their password + authenticator sign-in.
 */
export async function linkSchoolLogin(contactId: string, email: string): Promise<'linked' | 'team-member'> {
  const admin = createAdminClient();
  const { data: isTeam, error: teamError } = await admin.rpc('is_team_email', { p_email: email });
  if (teamError) throw new Error('Could not check the email address');
  if (isTeam) return 'team-member';
  const { data: existing } = await admin.rpc('user_id_for_email', { p_email: email });
  let userId = existing as string | null;
  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error || !data.user) throw new Error('Could not create the school contact’s sign-in');
    userId = data.user.id;
  }
  const { error } = await admin.rpc('link_school_login', { p_contact: contactId, p_user: userId });
  if (error) throw new Error(error.message);
  return 'linked';
}
