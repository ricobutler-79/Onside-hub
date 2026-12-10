import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getZincCredentials, providerIdSchema, syncScreening, verifyWebhookSignature } from '@/lib/zinc';

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Zinc calls this when a background check changes. The URL contains our own
 * request id, which tells us which club's signing token to check against.
 *
 * The body is only a trigger: after checking the signature we fetch the latest
 * result from Zinc ourselves, so a replayed or altered message can't plant data.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ screeningId: string }> }) {
  const { screeningId } = await params;
  if (!z.uuid().safeParse(screeningId).success) return reply(404);

  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) return reply(413);
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return reply(413);

  const { data: target } = await createAdminClient()
    .rpc('screening_target', { p_screening: screeningId })
    .maybeSingle();
  const screening = target as { org_id: string; provider_request_id: string | null } | null;
  if (!screening) return reply(404);

  const credentials = await getZincCredentials(screening.org_id).catch(() => null);
  if (!credentials) return reply(404);
  // No signing token stored: nothing can be proved, so every message is refused and HR use Refresh.
  if (!credentials.signingSecret
    || !verifyWebhookSignature(rawBody, request.headers.get('x-zinc-webhook-signature'), credentials.signingSecret)) {
    return reply(401);
  }

  const body = z.object({ id: providerIdSchema }).safeParse(JSON.parse(rawBody));
  if (!body.success) return reply(400);
  if (screening.provider_request_id && screening.provider_request_id !== body.data.id) return reply(400);

  try {
    await syncScreening(screeningId, screening.org_id, body.data.id);
  } catch {
    // 5xx tells Zinc to try again later (if it retries); HR can also press Refresh.
    return reply(503);
  }
  return reply(200);
}

function reply(status: number) {
  return NextResponse.json({ ok: status === 200 }, { status, headers: { 'Cache-Control': 'no-store' } });
}
