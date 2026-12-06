'use server';

// The school check (OnsideID). No sign-in: a school enters the passcode Onside
// gave them and the visitor's DBS certificate number. check_staff_id() in the
// database decides everything (passcode, throttling, what is shown) and logs
// every attempt. The visitor's network address is never stored: only a keyed
// hash of it, so wrong guesses from one device can be slowed down.

import { createHmac } from 'node:crypto';
import { headers } from 'next/headers';
import { z } from 'zod';
import { fields, parseForm } from '@/lib/actions';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { PHOTO_BUCKET, photoDataUrl } from '@/lib/photos';

export type StaffCheckResult =
  | { kind: 'bad_passcode' | 'too_many' }
  | { kind: 'no_match'; school: string }
  | {
      kind: 'match';
      school: string;
      club: string;
      name: string;
      jobTitle: string | null;
      setting: string | null;
      current: boolean;
      cleared: boolean;
      dbsMonth: string | null;
      photo: string | null;
      checkedAt: string;
    };

export type StaffCheckState = { error?: string; passcode?: string; result?: StaffCheckResult };

type DbResult = {
  result: 'match' | 'no_match' | 'bad_passcode' | 'too_many';
  school?: string;
  club?: string;
  first_name?: string;
  last_name?: string;
  job_title?: string | null;
  setting?: string | null;
  current?: boolean;
  cleared?: boolean;
  dbs_month?: string | null;
  photo_path?: string | null;
  checked_at?: string;
};

async function clientKey() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('Missing SUPABASE_SECRET_KEY');
  const h = await headers();
  const address = h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  return createHmac('sha256', secret).update(`onside-id-check:${address}`).digest('hex');
}

export async function checkStaffId(_prev: StaffCheckState, form: FormData): Promise<StaffCheckState> {
  const input = parseForm(
    z.object({ club: fields.slug, passcode: z.string().max(30), dbs: z.string().max(30) }),
    form,
  );
  if (typeof input === 'string') return { error: 'Enter your school passcode and the DBS certificate number.' };

  try {
    // The visitor's own session if they happen to be signed in, otherwise anonymous.
    // check_staff_id() works the same either way.
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('check_staff_id', {
      p_club: input.club,
      p_passcode: input.passcode,
      p_dbs: input.dbs,
      p_client: await clientKey(),
    });
    if (error || !data) return { error: 'The check didn’t work. Please try again.', passcode: input.passcode };
    const r = data as DbResult;

    if (r.result !== 'match') {
      const result: StaffCheckResult = r.result === 'no_match'
        ? { kind: 'no_match', school: r.school ?? '' }
        : { kind: r.result };
      return { result, passcode: r.result === 'bad_passcode' ? undefined : input.passcode };
    }

    // The photo is in a private bucket and the school isn't signed in, so the
    // admin client fetches exactly the one file check_staff_id() just returned.
    let photo: string | null = null;
    if (r.photo_path) {
      const { data: blob } = await createAdminClient().storage.from(PHOTO_BUCKET).download(r.photo_path);
      photo = await photoDataUrl(blob);
    }

    return {
      passcode: input.passcode,
      result: {
        kind: 'match',
        school: r.school ?? '',
        club: r.club ?? '',
        name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
        jobTitle: r.job_title ?? null,
        setting: r.setting ?? null,
        current: Boolean(r.current),
        cleared: Boolean(r.cleared),
        dbsMonth: r.dbs_month ?? null,
        photo,
        checkedAt: r.checked_at ?? new Date().toISOString(),
      },
    };
  } catch {
    return { error: 'The check didn’t work. Please try again.', passcode: input.passcode };
  }
}
