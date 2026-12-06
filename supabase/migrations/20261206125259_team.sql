-- Onside Hub v2 — team management helpers for club owners.
-- Emails live in auth.users, which the API cannot read directly. These
-- functions expose only what an owner needs, only for their own club.

create or replace function public.team_members(p_org uuid)
returns table (user_id uuid, email text, role public.org_role, can_finance boolean, can_operations boolean, added_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can view the team' using errcode = '42501';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.can_finance, m.can_operations, m.created_at
    from public.memberships m
    join auth.users u on u.id = m.user_id
    where m.org_id = p_org
    order by m.role, u.email;
end;
$$;

-- Adds someone who already has an Onside Hub account (e.g. they work for two
-- clubs). Returns false when there is no account, so the app sends an invitation instead.
create or replace function public.add_existing_member(p_org uuid, p_email text, p_role public.org_role)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid;
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can add people' using errcode = '42501';
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then return false; end if;
  insert into public.memberships (org_id, user_id, role) values (p_org, v_user, p_role)
    on conflict (org_id, user_id) do nothing;
  return true;
end;
$$;

revoke all on function public.team_members(uuid), public.add_existing_member(uuid, text, public.org_role) from public, anon;
grant execute on function public.team_members(uuid), public.add_existing_member(uuid, text, public.org_role) to authenticated;
