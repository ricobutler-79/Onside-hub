import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Zinc Partner API v2 client (https://docs.zincwork.com).
 *
 * Credentials are per club, stored in Supabase Vault and read here with the
 * service role. They never reach the browser. Results from Zinc are written
 * only through the database function apply_zinc_update().
 */

const BASE_URL = 'https://api.zincwork.com/partner/v2/';
const REPORT_ORIGIN = 'https://app.zincwork.com/';

/** `definite` = Zinc certainly did not create anything, so it is safe to retry. */
export class ZincError extends Error {
  constructor(message: string, readonly definite = false) {
    super(message);
  }
}

export type ZincCredentials = {
  apiKey: string;
  /** Null until a webhook signing token is added: automatic updates are refused and HR press Refresh. */
  signingSecret: string | null;
  packageId: string | null;
  packageName: string | null;
};

export async function getZincCredentials(orgId: string): Promise<ZincCredentials | null> {
  const { data, error } = await createAdminClient().rpc('zinc_credentials', { p_org: orgId }).maybeSingle();
  if (error) throw new ZincError('Zinc settings are unavailable.');
  if (!data) return null;
  const row = data as { api_key: string; signing_secret: string | null; package_id: string | null; package_name: string | null };
  return { apiKey: row.api_key, signingSecret: row.signing_secret, packageId: row.package_id, packageName: row.package_name };
}

async function call(apiKey: string, path: string, init?: { method?: string; body?: unknown }) {
  try {
    return await fetch(BASE_URL + path, {
      method: init?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    });
  } catch {
    throw new ZincError('Onside Hub could not reach Zinc. Please try again.');
  }
}

// ------------------------------------------------------------------ packages --

const packageSchema = z.object({ id: z.string(), name: z.string(), includesCvCheck: z.boolean().optional() });
const packagesSchema = z.union([
  z.array(packageSchema),
  z.object({ packages: z.array(packageSchema) }).transform((v) => v.packages),
]);
export type ZincPackage = z.infer<typeof packageSchema>;

/** Packages this club can use. CV-check packages are excluded: Onside Hub doesn't send CVs. */
export async function listPackages(apiKey: string): Promise<ZincPackage[]> {
  const response = await call(apiKey, 'packages');
  if (response.status === 401 || response.status === 403) {
    throw new ZincError('Zinc didn’t accept that API key.', true);
  }
  if (!response.ok) throw new ZincError('Zinc couldn’t return its package list.');
  const parsed = packagesSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ZincError('Zinc returned an unexpected package list.');
  return parsed.data.filter((p) => !p.includesCvCheck);
}

// ---------------------------------------------------------------- requests --

export const providerIdSchema = z.string().regex(/^[A-Za-z0-9]{32}$/);

export async function createRequest(
  apiKey: string,
  input: { packageId: string; email: string; firstName: string; lastName: string; phone?: string | null; callbackUrl: string },
): Promise<string> {
  const response = await call(apiKey, 'checks', {
    method: 'POST',
    body: {
      package: input.packageId,
      candidate: {
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        ...(input.phone?.startsWith('+') ? { phoneNumber: input.phone } : {}),
      },
      resultsCallbackURL: input.callbackUrl,
    },
  });
  if (response.status === 402) throw new ZincError('Your Zinc account doesn’t have enough credits for this package.', true);
  if ([400, 401, 403, 422].includes(response.status)) {
    throw new ZincError('Zinc rejected the request. Check the candidate’s name and email, and the Zinc settings.', true);
  }
  const body = z.object({ id: providerIdSchema }).safeParse(await response.json().catch(() => null));
  if (!response.ok || !body.success) {
    throw new ZincError('Zinc didn’t confirm the request. Check the candidate in Zinc before trying again.');
  }
  return body.data.id;
}

export async function cancelRequest(apiKey: string, providerId: string) {
  const response = await call(apiKey, `delete?id=${encodeURIComponent(providerId)}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) throw new ZincError('Zinc couldn’t cancel the request.');
}

/** The full PDF report for a request (all checks). */
export async function fetchReportPdf(apiKey: string, providerId: string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await call(apiKey, `report?id=${encodeURIComponent(providerId)}`);
  if (!response.ok) throw new ZincError('Zinc hasn’t made a report available yet.');
  const text = await response.text();
  if (text.length > 15 * 1024 * 1024) throw new ZincError('The Zinc report is too large.');
  const body = z.object({ base64data: z.string() }).safeParse(JSON.parse(text));
  if (!body.success || !body.data.base64data.startsWith('JVBERi0')) {
    throw new ZincError('Zinc didn’t return a readable PDF.');
  }
  return new Uint8Array(Buffer.from(body.data.base64data, 'base64'));
}

// ----------------------------------------------------------------- results --

const checkSchema = z.object({
  type: z.string().nullish(),
  name: z.string().nullish(),
  status: z.string().nullish(),
  result: z.string().nullish(),
  report: z.record(z.string(), z.unknown()).nullish(),
});
const resultSchema = z.object({
  id: providerIdSchema,
  status: z.string().max(40),
  statusV2: z.string().max(40).optional(),
  result: z.enum(['clear', 'consider']).nullish(),
  reportUrl: z.string().nullish(),
  checks: z.array(checkSchema).nullish(),
  // Who the check is for, when Zinc says. Used only to stop a check being attached to the wrong person.
  candidate: z.object({ email: z.string().nullish() }).nullish(),
});
const searchSchema = z.object({ results: z.array(resultSchema) });

export type CheckSummary = { type: string; status: string };

const RETURNED = ['clear', 'consider', 'completed', 'reviewed', 'all-clear'];
const slug = (value: string | null | undefined) => (value ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');

/** Zinc sometimes sends only a human-readable name; map the ones we act on. */
function checkType(check: z.infer<typeof checkSchema>): string {
  const label = slug(check.type || check.name).replace(/-/g, ' ');
  if (/^(criminal( record)? check|(enhanced |standard |basic )?dbs( check)?)\b/.test(label)) return 'criminal-check';
  if (/^(uk )?right to work( check)?\b/.test(label)) return 'right-to-work-check';
  if (/^address (verification|check)\b/.test(label)) return 'address-check';
  return slug(check.type || check.name).slice(0, 40) || 'other';
}

function checkStatus(check: z.infer<typeof checkSchema>): string {
  const result = slug(check.result);
  if (result === 'consider') return 'consider';
  return (slug(check.status) || result || 'pending').slice(0, 40);
}

/** DBS certificate details, only from a single returned England & Wales criminal check. */
function dbsDetails(checks: z.infer<typeof checkSchema>[]) {
  const criminal = checks.filter(
    (c) => checkType(c) === 'criminal-check' && /england\s*(&|and)\s*wales/i.test(String(c.report?.country ?? c.name ?? '')),
  );
  const check = criminal.length === 1 ? criminal[0] : undefined;
  if (!check?.report || !RETURNED.includes(checkStatus(check))) return null;
  const report = check.report;
  const number = String(report.dbsCertificateNumber ?? report.certificateNumber ?? '').replace(/\s/g, '');
  const issued = String(report.certificateIssueDate ?? report.dbsCertificateIssueDate ?? '').slice(0, 10);
  const level = String(report.dbsLevel ?? '').toLowerCase().trim();
  return {
    certificateNumber: /^\d{12}$/.test(number) ? number : null,
    issuedOn: /^\d{4}-\d{2}-\d{2}$/.test(issued) ? issued : null,
    level: ['basic', 'standard', 'enhanced'].includes(level) ? level : null,
  };
}

/**
 * Fetch the latest state of a request from Zinc and record it.
 * Used by the webhook and by HR's "Refresh" button, so both give the same answer.
 */
export async function syncScreening(
  screeningId: string,
  orgId: string,
  providerId: string,
  expect?: { email: string | null },
) {
  const credentials = await getZincCredentials(orgId);
  if (!credentials) throw new ZincError('Zinc isn’t connected for this club.');

  // /search returns full check rows (with DBS report fields); /results is the fallback summary.
  let item: z.infer<typeof resultSchema> | undefined;
  const search = await call(credentials.apiKey, `search?id=${encodeURIComponent(providerId)}`);
  if (search.ok) {
    const parsed = searchSchema.safeParse(await search.json().catch(() => null));
    const matches = parsed.success ? parsed.data.results.filter((r) => r.id === providerId) : [];
    if (matches.length === 1) item = matches[0];
  }
  if (!item) {
    const result = await call(credentials.apiKey, `results?id=${encodeURIComponent(providerId)}`);
    const parsed = resultSchema.safeParse(await result.json().catch(() => null));
    if (!result.ok || !parsed.success || parsed.data.id !== providerId) {
      throw new ZincError('Zinc progress is unavailable right now. Try again shortly.');
    }
    item = parsed.data;
  }

  // Attaching an existing check: if Zinc names the candidate's email and it isn't this person's, record nothing.
  const theirs = item.candidate?.email?.trim().toLowerCase();
  if (expect?.email && theirs && theirs !== expect.email.trim().toLowerCase()) {
    throw new ZincError('That Zinc check was made for a different email address, so it wasn’t attached.', true);
  }

  const checks: CheckSummary[] = (item.checks ?? []).map((c) => ({ type: checkType(c), status: checkStatus(c) }));
  const dbs = dbsDetails(item.checks ?? []);
  const reportUrl = item.reportUrl?.startsWith(REPORT_ORIGIN) ? item.reportUrl : null;

  const { error } = await createAdminClient().rpc('apply_zinc_update', {
    p_screening: screeningId,
    p_provider_request_id: providerId,
    p_status: item.status,
    p_status_v2: item.statusV2 ?? null,
    p_result: item.result ?? null,
    p_checks: checks.slice(0, 30),
    p_report_url: reportUrl,
    p_dbs_certificate_number: dbs?.certificateNumber ?? null,
    p_dbs_issued_on: dbs?.issuedOn ?? null,
    p_dbs_level: dbs?.level ?? null,
  });
  if (error) throw new ZincError('The Zinc update couldn’t be saved.');
}

/** Record Onside Hub's own knowledge of a request (e.g. just created, or cancelled). */
export async function recordScreening(
  screeningId: string,
  providerId: string,
  state: { status: string; statusV2?: string },
) {
  const { error } = await createAdminClient().rpc('apply_zinc_update', {
    p_screening: screeningId,
    p_provider_request_id: providerId,
    p_status: state.status,
    p_status_v2: state.statusV2 ?? null,
    p_result: null,
    p_checks: null,
    p_report_url: null,
    p_dbs_certificate_number: null,
    p_dbs_issued_on: null,
    p_dbs_level: null,
  });
  if (error) throw new ZincError('The Zinc request couldn’t be saved.');
}

// ---------------------------------------------------------------- webhooks --

/**
 * Zinc signs each webhook with HMAC-SHA256 (hex) in `x-zinc-webhook-signature`.
 * Zinc's own example signs JSON.stringify(body), which can differ from the raw
 * bytes, so both forms are accepted. Comparison is constant-time.
 */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(signature.toLowerCase(), 'hex');
  const candidates = [rawBody];
  try {
    candidates.push(JSON.stringify(JSON.parse(rawBody)));
  } catch {
    return false;
  }
  return candidates.some((body) => {
    const digest = createHmac('sha256', secret).update(body, 'utf8').digest();
    return digest.length === expected.length && timingSafeEqual(digest, expected);
  });
}
