import 'server-only';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * Work out a file's real type from its first bytes. The browser-supplied type
 * and file extension are ignored because they are trivial to fake.
 */
export function detectMimeType(bytes: Uint8Array): string | null {
  const starts = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf'; // %PDF-
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  const brand = new TextDecoder().decode(bytes.slice(4, 12));
  if (['ftypheic', 'ftypheix', 'ftypmif1', 'ftyphevc'].includes(brand)) return 'image/heic';
  return null;
}

/** Keep a readable, harmless display name. It is never used in a storage path. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'document';
  const cleaned = base.replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 200);
  return cleaned || 'document';
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
