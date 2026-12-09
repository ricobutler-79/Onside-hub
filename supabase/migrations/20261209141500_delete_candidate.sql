-- Deleting a candidate: owner only, and only someone who is still an applicant. Staff are never deleted
-- here. Everything held about them goes with them (their checks, documents, form, references and
-- signature requests all cascade from the person). Returns the storage paths of their files so the
-- caller can remove those too; the row delete is audited by the existing people_audit trigger.
create or replace function public.delete_candidate(p_person uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_status public.person_status;
  v_paths text[];
begin
  select org_id, status into v_org, v_status from public.people where id = p_person;
  if v_org is null then
    raise exception 'Candidate not found' using errcode = 'P0002';
  end if;
  if not app.is_owner(v_org) then
    raise exception 'Only an owner can delete a candidate' using errcode = '42501';
  end if;
  if v_status <> 'applicant' then
    raise exception 'Only candidates who have not started can be deleted' using errcode = '22023';
  end if;
  if exists (select 1 from public.memberships m join public.people p on p.user_id = m.user_id
             where p.id = p_person and m.org_id = v_org) then
    raise exception 'This person has a team login, so they cannot be deleted here' using errcode = '22023';
  end if;

  select coalesce(array_agg(d.storage_path) filter (where d.storage_path is not null), '{}')
    into v_paths from public.documents d where d.person_id = p_person;

  delete from public.people where id = p_person and org_id = v_org;
  return v_paths;
end;
$$;
revoke all on function public.delete_candidate(uuid) from public, anon;
grant execute on function public.delete_candidate(uuid) to authenticated;
