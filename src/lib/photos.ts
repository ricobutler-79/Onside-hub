import 'server-only';
import { NextResponse } from 'next/server';
import { detectMimeType } from '@/lib/files';

// Staff photos for OnsideID live in the private `staff-photos` bucket.
// The strict CSP only allows images from this site, so photos are never shown
// by a Supabase link: they are passed through our own routes, or (on the
// school check, which has no sign-in) sent once as a data URL.

export const PHOTO_BUCKET = 'staff-photos';
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png'];

/** Image bytes for an <img>, never cached, and only if they really are a JPEG or PNG. */
export async function photoResponse(blob: Blob | null) {
  if (!blob) return new NextResponse('Not found', { status: 404 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = detectMimeType(bytes);
  if (!type || !PHOTO_TYPES.includes(type)) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(bytes, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** The photo as a data: URL, for the school check result. */
export async function photoDataUrl(blob: Blob | null): Promise<string | null> {
  if (!blob || blob.size > MAX_PHOTO_BYTES) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = detectMimeType(bytes);
  if (!type || !PHOTO_TYPES.includes(type)) return null;
  return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
}
