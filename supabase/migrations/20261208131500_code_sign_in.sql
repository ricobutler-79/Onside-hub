-- Sign-in by emailed one-time code for team members who are not HR.
--
-- The owner's decision (8 Dec 2026): owner, HR manager and recruiter keep password + authenticator
-- app. Everyone else on the team signs in with a one-time code sent to their email address, with no
-- password. This file adds that as a new rule; it does not touch the admin-role rules:
--
--   * app.has_role() is unchanged: admin roles still count only in a two-step (aal2) session.
--   * The vault (app.recent_mfa) is unchanged.
--   * A password on its own still opens nothing, for anyone.
--
-- What changes: finance and operations access that the owner has switched on for a member whose
-- role is 'staff' now also counts in a session started by an emailed one-time code in the last
-- seven days. Before, it needed the authenticator app.

-- True when this session was started with an emailed one-time code (or one-time link) recently.
-- Supabase records how a session began in the token's "amr" claim; "otp" is the emailed kind.
create or replace function app.code_verified(p_days integer default 7)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) e
    where e ->> 'method' = 'otp'
      and (e ->> 'timestamp') ~ '^\d+$'
      and (e ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - p_days * 86400);
$$;

-- Is this session strong enough for a member with this role?
-- Admin roles: two-step only. Staff: two-step, or a recent emailed code.
create or replace function app.trusted_session(p_role public.org_role)
returns boolean
language sql stable
set search_path = ''
as $$
  select app.mfa_verified() or (p_role = 'staff' and app.code_verified());
$$;

grant execute on function app.code_verified(integer), app.trusted_session(public.org_role) to authenticated;

create or replace function app.is_finance(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid()
      and (m.role = 'owner' or m.can_finance)
      and app.trusted_session(m.role));
$$;

create or replace function app.is_operations(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid()
      and (m.role = 'owner' or m.can_operations)
      and app.trusted_session(m.role));
$$;

-- Server-only: how a team email signs in. 'authenticator' if it holds an admin role in any club,
-- 'code' if it is on a team with the staff role only, null if it is not a team email. The sign-in
-- page uses it to send codes only to people who may use one; it is never shown to the visitor.
create or replace function public.team_sign_in_method(p_email text)
returns text language sql stable security definer set search_path = ''
as $$
  select case when bool_or(m.role <> 'staff') then 'authenticator'
              when count(*) > 0 then 'code' end
  from auth.users u join public.memberships m on m.user_id = u.id
  where lower(u.email) = lower(trim(p_email));
$$;
revoke all on function public.team_sign_in_method(text) from public, anon, authenticated;
grant execute on function public.team_sign_in_method(text) to service_role;
