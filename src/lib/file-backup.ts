import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * A second copy of every uploaded file, kept in the private "files-backup" bucket (database backups
 * don't include Storage). Copies only files not already there, under the same path prefixed with the
 * source bucket. Nothing is ever deleted from the copy. Server role only: the bucket has no policies.
 * Returns counts only; no file names or personal data are logged or returned.
 */
export const BACKED_UP_BUCKETS = ['people-documents', 'club-documents', 'staff-photos'] as const;
const BACKUP_BUCKET = 'files-backup';
/** Keep each run short; anything left is copied on the next run. */
const MAX_PER_RUN = 200;

async function listAll(admin: SupabaseClient, bucket: string, prefix = '', depth = 0): Promise<string[]> {
  const found: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw new Error('list failed');
    for (const item of data ?? []) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      // Folders come back without an id; files have one.
      if (item.id) found.push(path);
      else if (depth < 5) found.push(...await listAll(admin, bucket, path, depth + 1));
    }
    if (!data || data.length < 1000) break;
  }
  return found;
}

export async function backUpFiles(admin: SupabaseClient): Promise<{ copied: number; failed: number; left: number }> {
  const already = new Set(await listAll(admin, BACKUP_BUCKET));
  let copied = 0;
  let failed = 0;
  let left = 0;
  for (const bucket of BACKED_UP_BUCKETS) {
    for (const path of await listAll(admin, bucket)) {
      const target = `${bucket}/${path}`;
      if (already.has(target)) continue;
      if (copied + failed >= MAX_PER_RUN) { left += 1; continue; }
      try {
        const { data: blob, error } = await admin.storage.from(bucket).download(path);
        if (error || !blob) throw new Error('download failed');
        const { error: upError } = await admin.storage.from(BACKUP_BUCKET)
          .upload(target, blob, { contentType: blob.type || 'application/octet-stream', upsert: false });
        if (upError) throw new Error('upload failed');
        copied += 1;
      } catch {
        failed += 1;
      }
    }
  }
  return { copied, failed, left };
}
