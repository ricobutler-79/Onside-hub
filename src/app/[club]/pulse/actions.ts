'use server';

// Pulse weekly reports (owner and operations access). Reports are parsed with the
// v1 parser and validated before saving; totals are worked out by the database.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireOperations } from '@/lib/auth';
import { backWith, fields, friendlyError, parseForm, pathFrom } from '@/lib/actions';
import { parseReport, summarise } from '@/lib/pulse/report-parser';
import { formatReportValidationError, reportRowsSchema } from '@/lib/pulse/report-validation';

export type PulsePreview = {
  activities: number;
  bookings: number;
  grossPence: number;
  warnings: string[];
  adjustments: string[];
  /** This setting already has a report for the week: saving replaces it, it never adds to it. */
  replaces: boolean;
  /** The setting and week that were checked, so it is plain what Save will write to. */
  siteId: string;
  siteName: string;
  week: string;
};
export type PulseImportState = {
  error?: string;
  preview?: PulsePreview;
  values?: Record<string, string>;
};

/** Step 1 "Check" shows what was read; step 2 "Save" re-reads the same paste and saves it. */
export async function importReport(_previous: PulseImportState, form: FormData): Promise<PulseImportState> {
  const values = Object.fromEntries(
    ['club', 'site_id', 'week', 'raw', 'notes'].map((k) => [k, String(form.get(k) ?? '')]),
  );
  const input = parseForm(
    z.object({
      club: fields.slug,
      site_id: fields.uuid,
      week: fields.date,
      raw: z.string().min(1, 'paste the weekly report').max(500_000),
      notes: z.string().max(4000).optional(),
      intent: z.enum(['check', 'save']),
      replace: z.literal('on').optional(),
      checked_site: fields.uuid.optional(),
      checked_week: fields.date.optional(),
    }),
    form,
  );
  if (typeof input === 'string') return { error: input, values };
  if (new Date(`${input.week}T12:00:00Z`).getUTCDay() !== 1) {
    return { error: 'Choose the Monday the week starts on.', values };
  }

  const { supabase, club } = await requireOperations(input.club);
  const { data: site } = await supabase.from('sites').select('id, name').eq('id', input.site_id).eq('org_id', club.id).maybeSingle();
  if (!site) return { error: 'Choose a site.', values };

  let parsed;
  try {
    parsed = parseReport(input.raw, site.name as string);
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'The report couldn’t be read.', values };
  }
  const valid = reportRowsSchema.safeParse(parsed.rows);
  if (!valid.success) return { error: formatReportValidationError(valid.error, parsed.rows), values };

  const { data: existing } = await supabase.from('weekly_reports').select('id')
    .eq('site_id', site.id).eq('week_start', input.week).maybeSingle();
  const totals = summarise(valid.data);
  const preview: PulsePreview = {
    activities: valid.data.length,
    bookings: totals.bookings,
    grossPence: Math.round(totals.gross * 100),
    warnings: parsed.warnings,
    adjustments: parsed.adjustments ?? [],
    replaces: Boolean(existing),
    siteId: site.id as string,
    siteName: site.name as string,
    week: input.week,
  };
  if (input.intent === 'check') return { preview, values };

  // Save only what was checked: the same setting and week the preview was for.
  if (input.checked_site !== site.id || input.checked_week !== input.week) {
    return { error: 'The setting or week changed after the check. Press Check again, then save.', values };
  }
  if (existing && input.replace !== 'on') {
    return { error: 'This setting already has a report for that week. Check it again, then press Replace report.', preview, values };
  }
  const { error } = await supabase.from('weekly_reports').upsert(
    { org_id: club.id, site_id: site.id, week_start: input.week, rows: valid.data, notes: input.notes ?? '' },
    { onConflict: 'site_id,week_start' },
  );
  if (error) return { error: friendlyError(error), preview, values };
  redirect(`/${club.slug}/pulse/${site.id}?week=${input.week}&notice=${encodeURIComponent('Report saved.')}`);
}

export async function saveNotes(form: FormData) {
  const back = pathFrom(form, (club, id) => `/${club}/pulse/${id('site_id')}`);
  const input = parseForm(
    z.object({ club: fields.slug, site_id: fields.uuid, report_id: fields.uuid, week: fields.date, notes: z.string().max(4000).optional() }),
    form,
  );
  if (typeof input === 'string') backWith(back, 'error', input);
  const { supabase, club } = await requireOperations(input.club);
  const { error } = await supabase.from('weekly_reports').update({ notes: input.notes ?? '' })
    .eq('id', input.report_id).eq('org_id', club.id);
  const target = `${back}?week=${input.week}`;
  if (error) backWith(target, 'error', friendlyError(error));
  revalidatePath(back);
  backWith(target, 'notice', 'Notes saved.');
}
