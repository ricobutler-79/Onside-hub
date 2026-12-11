-- Team & access: who has been invited but has never signed in, so the owner can see an
-- invitation that ran out and send a fresh one. Owner only, like the rest of the team list.
create or replace function public.team_not_signed_in(p_org uuid)
returns setof uuid
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can view the team' using errcode = '42501';
  end if;
  return query
    select m.user_id
    from public.memberships m
    join auth.users u on u.id = m.user_id
    where m.org_id = p_org and u.last_sign_in_at is null;
end;
$$;
revoke all on function public.team_not_signed_in(uuid) from public, anon;
grant execute on function public.team_not_signed_in(uuid) to authenticated;
