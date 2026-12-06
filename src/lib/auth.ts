import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { Club, Role } from '@/lib/types';

/**
 * Signed-in user who has completed two-step sign-in.
 * Redirects to sign-in, two-step setup or two-step verification as needed.
 * Cached per request, so calling it from layouts, pages and actions is cheap.
 */
export const requireUser = cache(async () => {
  const supabase = await createClient();

  // getClaims() verifies the session token's signature; never trust getSession() alone.
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) redirect('/sign-in');

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') {
    redirect(aal?.nextLevel === 'aal2' ? '/mfa/verify' : '/mfa/setup');
  }

  return {
    supabase,
    userId: data.claims.sub,
    email: (data.claims.email as string | undefined) ?? '',
  };
});

/**
 * The user's membership of the club in the URL. Returns 404 (rather than
 * "forbidden") when they are not a member, so club names cannot be probed.
 * Pass `allow` to restrict a page to certain roles.
 */
export const requireMember = cache(async (clubSlug: string, allow?: readonly Role[]) => {
  const user = await requireUser();

  const { data: clubRow } = await user.supabase
    .from('organisations')
    .select('id, name, slug, required_references')
    .eq('slug', clubSlug)
    .maybeSingle();
  const club = clubRow as Club | null;
  if (!club) notFound();

  const { data: membershipRow } = await user.supabase
    .from('memberships')
    .select('role, can_finance, can_operations')
    .eq('org_id', club.id)
    .eq('user_id', user.userId)
    .maybeSingle();
  const membership = membershipRow as { role: Role; can_finance: boolean; can_operations: boolean } | null;
  if (!membership) notFound();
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
