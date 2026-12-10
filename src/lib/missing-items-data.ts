import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApplicantFile } from '@/lib/applicant-files';
import { missingItems, type MissingInput, type MissingItem } from '@/lib/missing-items';

/**
 * Gather what the hub holds about one application and work out what is still missing from the
 * candidate. Uses the caller's own client, so row level security applies: things a recruiter
 * can't see (declarations, documents to sign) are simply not offered to them.
 */
export async function loadMissingItems(
  supabase: SupabaseClient,
  orgId: string,
  applicationId: string,
  personId: string,
  hr: boolean,
): Promise<MissingItem[]> {
  const [{ data: formRow }, { data: tasks }, { data: files }, { count: refs }, declaration, signing] = await Promise.all([
    supabase.from('application_forms').select('status').eq('application_id', applicationId).maybeSingle(),
    supabase.from('application_tasks').select('key, status').eq('application_id', applicationId).eq('key', 'application_pack'),
    supabase.from('documents').select('kind, review_status').eq('org_id', orgId).eq('person_id', personId).eq('from_applicant', true),
    supabase.from('referee_requests').select('id', { count: 'exact', head: true }).eq('application_id', applicationId),
    hr ? supabase.from('safeguarding_declarations').select('application_id').eq('application_id', applicationId).maybeSingle() : null,
    hr
      ? supabase.from('signature_requests').select('id', { count: 'exact', head: true })
          .eq('org_id', orgId).eq('person_id', personId).eq('status', 'awaiting_employee')
      : null,
  ]);
  const formStatus = ((formRow as { status: MissingInput['formStatus'] } | null)?.status) ?? null;
  const pack = ((tasks ?? []) as { status: string }[])[0];
  return missingItems({
    formStatus,
    formDoneElsewhere: !formStatus && (pack?.status === 'done' || pack?.status === 'not_applicable'),
    files: (files ?? []) as Pick<ApplicantFile, 'kind' | 'review_status'>[],
    refereeCount: refs ?? 0,
    hasDeclaration: declaration ? Boolean(declaration.data) : null,
    toSign: signing ? (signing.count ?? 0) : null,
  });
}
