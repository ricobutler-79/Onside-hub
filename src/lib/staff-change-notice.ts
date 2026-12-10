import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { brandedEmail } from '@/lib/branded-email';
import { sendEmail } from '@/lib/email';
import { createAdminClient } from '@/lib/supabase/admin';
import { timeText } from '@/lib/rota';

/**
 * Rota: tell the school when the member of staff on a session changes.
 *
 * After a swap the rota asks "Do you want to email the school?". Saying yes sends the site's own
 * contact (set by HR under Rota, Schools) the new person's name, DBS certificate number, DBS issue
 * date and that the check is verified, in an Onside-branded email.
 *
 * The signed-in person's own session asks staff_change_notice(), which checks they manage the rota
 * and says whether the email can go; it never returns a DBS number. The number and date are read
 * with the server role from staff_change_notice_details() and go straight into the email: they are
 * never shown on a page, logged or returned. record_staff_change_notice() then keeps who was told.
 */
export type StaffChangeNotice = {
  shift_id: string;
  site_id: string;
  site_name: string;
  contact_name: string | null;
  contact_email: string | null;
  person_id: string;
  person_name: string;
  shift_date: string;
  starts_at: string;
  ends_at: string;
  label: string;
  dbs_ready: boolean;
  last_sent_at: string | null;
};

export type StaffChangeResult = 'sent' | 'no-shift' | 'no-contact' | 'dbs-not-verified' | 'failed';

/** What the rota needs to ask the question. Null when the shift has nobody on it or can't be seen. */
export async function staffChangeNotice(supabase: SupabaseClient, shiftId: string): Promise<StaffChangeNotice | null> {
  const { data, error } = await supabase.rpc('staff_change_notice', { p_shift: shiftId }).maybeSingle();
  if (error || !data) return null;
  return data as StaffChangeNotice;
}

const longDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDate = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The email itself: one place, so the test email is the same as the real one. */
function staffChangeEmail(m: {
  clubName: string; contactName: string | null; personName: string; siteName: string;
  shiftDate: string; startsAt: string; endsAt: string; label: string; dbsNumber: string; dbsDate: string;
}): { subject: string; html: string } {
  const when = `${longDay(m.shiftDate)}, ${timeText(m.startsAt)} to ${timeText(m.endsAt)}`;
  return {
    subject: `Change of staff at ${m.siteName}: ${m.personName}`,
    html: brandedEmail({
      heading: 'Change of staff',
      paragraphs: [
        `${m.contactName ? `Hi ${m.contactName.split(' ')[0]}, ` : ''}${m.personName} from ${m.clubName} will be working at ${m.siteName} on ${when} (${m.label}).`,
        'Their details for your single central record are below.',
      ],
      facts: [
        ['Name', m.personName],
        ['DBS certificate number', m.dbsNumber],
        ['DBS issue date', shortDate(m.dbsDate)],
        ['DBS check', `Verified by ${m.clubName}`],
      ],
      footnote: 'If you weren’t expecting this change, please contact the Onside office.',
      footer: `Sent by ${m.clubName} through Onside Hub because the staffing for a session at your school changed.`,
    }),
  };
}

/**
 * A test of the school email, sent to the person asking. Every detail is made up: it reads no shift,
 * no member of staff and no DBS record, and nothing is recorded.
 */
export async function sendStaffChangeSample(club: { name: string }, to: string): Promise<boolean> {
  const sample = staffChangeEmail({
    clubName: club.name, contactName: null, personName: 'Alex Sample', siteName: 'Sample Primary School',
    shiftDate: new Date().toISOString().slice(0, 10), startsAt: '15:15', endsAt: '16:30', label: 'Kids Club',
    dbsNumber: '001234567890 (sample)', dbsDate: '2026-09-01',
  });
  return sendEmail({ to, subject: `Test: ${sample.subject}`, html: sample.html });
}

export async function sendStaffChangeNotice(
  supabase: SupabaseClient,
  club: { name: string },
  shiftId: string,
): Promise<{ result: StaffChangeResult; notice: StaffChangeNotice | null }> {
  const notice = await staffChangeNotice(supabase, shiftId);
  if (!notice) return { result: 'no-shift', notice };
  if (!notice.contact_email) return { result: 'no-contact', notice };
  if (!notice.dbs_ready) return { result: 'dbs-not-verified', notice };

  const { data } = await createAdminClient().rpc('staff_change_notice_details', { p_shift: shiftId }).maybeSingle();
  const dbs = data as { dbs_number: string; dbs_date: string } | null;
  if (!dbs?.dbs_number || !dbs.dbs_date) return { result: 'dbs-not-verified', notice };

  const sent = await sendEmail({
    to: notice.contact_email,
    ...staffChangeEmail({
      clubName: club.name, contactName: notice.contact_name, personName: notice.person_name, siteName: notice.site_name,
      shiftDate: notice.shift_date, startsAt: notice.starts_at, endsAt: notice.ends_at, label: notice.label,
      dbsNumber: dbs.dbs_number, dbsDate: dbs.dbs_date,
    }),
  });
  if (!sent) return { result: 'failed', notice };

  const { error } = await supabase.rpc('record_staff_change_notice', { p_shift: shiftId });
  if (error) console.error('Staff change notice sent but not recorded', error.code);
  return { result: 'sent', notice };
}
