import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { brandedEmail } from '@/lib/branded-email';
import { sendEmail } from '@/lib/email';
import { env } from '@/lib/env';
import { buildDigests, digestSubject, type DigestRow } from '@/lib/recruitment-digest';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/**
 * The daily recruitment update. Vercel's scheduler calls this each weekday morning (vercel.json)
 * with the CRON_SECRET; anyone else gets a 404. For each club with open applicants it emails HR
 * managers and recruiters (the owner if there are none) one summary: every open applicant, what
 * we need to do and what we are waiting on. Names and to-do lines only; nothing from a form,
 * file, reference or check. Nothing personal is logged or returned.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret ?? ''}`;
  if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return new NextResponse(null, { status: 404 });
  }

  const { data, error } = await createAdminClient().rpc('recruitment_digest');
  if (error) return NextResponse.json({ ok: false }, { status: 500 });

  const digests = buildDigests((data ?? []) as DigestRow[], Date.now());
  let sent = 0;
  for (const club of digests) {
    const waitingOnUs = club.applicants.filter((a) => a.ours.length > 0).length;
    const html = brandedEmail({
      heading: 'Recruitment: what’s outstanding',
      paragraphs: [
        `${club.applicants.length} open applicant${club.applicants.length === 1 ? '' : 's'} at ${club.orgName}. ${
          waitingOnUs > 0 ? `${waitingOnUs} need${waitingOnUs === 1 ? 's' : ''} something from us.` : 'Nothing is waiting on us today.'}`,
      ],
      facts: club.applicants.map((a) => [
        `${a.name}${a.role ? `, ${a.role}` : ''}${a.stuckDays !== null ? ` (quiet for ${a.stuckDays} days)` : ''}`,
        [
          a.ours.length ? `Our move: ${a.ours.join('; ')}.` : '',
          a.theirs.length ? `Waiting on: ${a.theirs.join('; ')}.` : '',
        ].filter(Boolean).join(' ') || 'Nothing outstanding.',
      ]),
      button: { label: 'Open recruitment', url: `${env.siteUrl}/${club.orgSlug}/recruitment` },
      footnote: 'You get this each weekday morning while there are open applicants. It stops by itself when there are none.',
    });
    for (const to of club.recipients) {
      if (await sendEmail({ to, subject: digestSubject(club), html })) sent += 1;
    }
  }
  return NextResponse.json({ ok: true, clubs: digests.length, sent });
}
