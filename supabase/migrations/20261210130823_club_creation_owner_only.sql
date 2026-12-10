-- Setting up a new club is for existing club owners only.
-- Before this, anyone signed in with two-step could create a club of their own. It was always
-- separate from every other club's records, but it is a door nobody needs. Now a new club can be
-- created only by someone who already owns a club (two-step session), or when the hub has no
-- clubs at all (first set-up).

create or replace function public.can_create_organisation()
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and app.mfa_verified() and (
    not exists (select 1 from public.organisations)
    or exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.role = 'owner')
  );
$$;

revoke all on function public.can_create_organisation() from public, anon;
grant execute on function public.can_create_organisation() to authenticated;

create or replace function public.create_organisation(p_name text, p_slug text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not app.mfa_verified() then raise exception 'Set up two-step sign-in first'; end if;
  if not public.can_create_organisation() then
    raise exception 'Only an existing club owner can set up a new club' using errcode = '42501';
  end if;
  insert into public.organisations (name, slug) values (trim(p_name), lower(trim(p_slug)))
    returning id into v_id;
  insert into public.memberships (org_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end;
$$;
