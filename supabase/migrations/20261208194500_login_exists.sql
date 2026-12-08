-- Server-only: does a login already exist for this email address?
-- The portal's "email me a sign-in link" uses it before it makes a one-time link, so that asking
-- for a link can never create a login for an address nobody invited. Never shown to the visitor.
create or replace function public.login_exists(p_email text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from auth.users u where lower(u.email) = lower(trim(p_email)));
$$;
revoke all on function public.login_exists(text) from public, anon, authenticated;
grant execute on function public.login_exists(text) to service_role;
