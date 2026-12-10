import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { Club, Role } from '@/lib/types';

/**
 * Signed-in user whose session is strong enough for their role.
 *  - Owner, HR manager, recruiter (and anyone not yet on a team): password + authenticator app.
 *  - Team members with the staff role only: a one-time code emailed in the last CODE_DAYS days.
 * Redirects to sign-in, two-step setup or two-step verification as needed. The database applies
 * the same rules (app.has_role, app.trusted_session); this only decides where to send people.
 * Cached per request, so calling it from layouts, pages and actions is cheap.
 */
export const requireUser = cache(async () => {
  const supabase = await createClient();

  // getClaims() verifies the session token's signature; never trust getSession() alone.
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) redirect('/sign-in');

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') {
    const { data: rows } = await supabase.from('memberships').select('role').eq('user_id', data.claims.sub);
    const roles = ((rows ?? []) as { role: Role }[]).map((row) => row.role);
    const staffOnly = roles.length > 0 && roles.every((role) => role === 'staff');
    if (!staffOnly) redirect(aal?.nextLevel === 'aal2' ? '/mfa/verify' : '/mfa/setup');

    const codeAt = methodAt(data.claims, 'otp');
    if (!codeAt || codeAt < Date.now() / 1000 - CODE_DAYS * 86400) {
      redirect(`/sign-in?as=staff&notice=${encodeURIComponent('Please sign in again with a code sent to your email.')}`);
    }
  }

  return {
    supabase,
    userId: data.claims.sub,
    email: (data.claims.email as string | undefined) ?? '',
    mfaAt: methodAt(data.claims, 'totp'),
  };
});

/** How long an emailed sign-in code keeps a staff session going. Must match app.code_verified(). */
export const CODE_DAYS = 7;

/** How long the vault stays open after entering an authenticator code. Must match app.recent_mfa(). */
export const VAULT_MINUTES = 10;

/**
 * When the session last used a sign-in method (Unix seconds), from Supabase's "amr" claim:
 * "totp" is the authenticator app, "otp" an emailed one-time code or link.
 */
function methodAt(claims: object, method: 'totp' | 'otp'): number | null {
  const amr = (claims as { amr?: { method?: string; timestamp?: number }[] }).amr;
  const times = (Array.isArray(amr) ? amr : [])
    .filter((entry) => entry?.method === method && typeof entry.timestamp === 'number')
    .map((entry) => entry.timestamp as number);
  return times.length ? Math.max(...times) : null;
}

/**
 * When the vault locks again (ms since 1970), or null if it's locked now.
 * The database checks the same thing (app.recent_mfa()); this only decides what to show.
 */
export function vaultOpenUntil(mfaAt: number | null): number | null {
  if (!mfaAt) return null;
  const until = (mfaAt + VAULT_MINUTES * 60) * 1000;
  return until > Date.now() ? until : null;
}

/** The two-step code page, asking for a fresh code to open the vault, then back to `next`. */
export const vaultUnlockPath = (next: string) => `/mfa/verify?reason=vault&next=${encodeURIComponent(next)}`;

/**
 * The user's membership of the club in the URL. Returns 404 (rather than
 * "forbidden") when they are not a member, so club names cannot be probed.
 * Pass `allow` to restrict a page to certain roles.
 */
export const requireMember = cache(async (clubSlug: string, allow?: readonly Role[]) => {
  const user = await requireUser();

  // One round trip: the membership with its club. Row level security is unchanged (both tables are still
  // read as the signed-in user), and "not a member" and "no such club" still look the same: no row.
  const { data: row } = await user.supabase
    .from('memberships')
    .select('role, can_finance, can_operations, organisations!inner ( id, name, slug, required_references )')
    .eq('organisations.slug', clubSlug)
    .eq('user_id', user.userId)
    .maybeSingle();
  const membership = row as unknown as
    { role: Role; can_finance: boolean; can_operations: boolean; organisations: Club | null } | null;
  const club = membership?.organisations ?? null;
  if (!membership || !club) notFound();
  if (allow && !allow.includes(membership.role)) notFound();

  const finance = membership.role === 'owner' || membership.can_finance;
  const operations = membership.role === 'owner' || membership.can_operations;
  return { ...user, club, role: membership.role, finance, operations };
});

// What each role may do. The database enforces the same rules; these only
// decide which buttons to show.
export const canRecruit = (role: Role) => role !== 'staff';
export const isHr = (role: Role) => role === 'owner' || role === 'hr_manager';
export const isOwner = (role: Role) => role === 'owner';

/** Franchise figures: the owner, or members the owner has given finance access. */
export const requireFinance = cache(async (clubSlug: string) => {
  const member = await requireMember(clubSlug);
  if (!member.finance) notFound();
  return member;
});

/** Pulse and the rota: the owner, or members the owner has given operations access. */
export const requireOperations = cache(async (clubSlug: string) => {
  const member = await requireMember(clubSlug);
  if (!member.operations) notFound();
  return member;
});

export const ADMIN_ROLES: readonly Role[] = ['owner', 'hr_manager', 'recruiter'];
export const HR_ROLES: readonly Role[] = ['owner', 'hr_manager'];

/**
 * An applicant signed in by emailed link. No two-step sign-in and no club
 * membership: row level security limits them to their own application.
 */
export const requireApplicant = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) redirect('/apply/sign-in');
  return { supabase, userId: data.claims.sub, email: (data.claims.email as string | undefined) ?? '' };
});
