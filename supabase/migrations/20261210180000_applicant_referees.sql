-- Candidates add and correct their own referees from the portal.
-- They never see a reference itself: only the names and contact details they gave us, and whether
-- we have asked yet. Once HR has sent a request to a referee it can no longer be changed or removed.

alter table public.referee_requests
  add column from_applicant boolean not null default false;

-- The caller's own active applications, with the club name, for the portal.
create or replace function public.my_open_applications()
returns table (application_id uuid, club_name text, references_needed int)
language sql stable security definer set search_path = ''
as $$
  select a.id, o.name, o.required_references::int
  from public.applications a
  join public.people p on p.id = a.person_id and p.user_id = (select auth.uid())
  join public.organisations o on o.id = a.org_id
  where a.outcome = 'active';
$$;

-- The referees on the caller's own active applications. Never the reference, notes or tokens.
create or replace function public.my_referees()
returns table (id uuid, application_id uuid, referee_name text, referee_email text, referee_org text,
               relationship text, can_change boolean)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.application_id, r.referee_name, r.referee_email, r.referee_org, r.relationship,
         r.status = 'draft'
  from public.referee_requests r
  join public.applications a on a.id = r.application_id and a.outcome = 'active'
  join public.people p on p.id = a.person_id and p.user_id = (select auth.uid())
  order by r.created_at;
$$;

-- Add (p_referee null) or correct one of the caller's own referees. Only while HR hasn't asked them yet.
create or replace function public.save_my_referee(
  p_application uuid, p_referee uuid, p_name text, p_email text, p_org text, p_relationship text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
begin
  select a.org_id into v_org
  from public.applications a
  join public.people p on p.id = a.person_id and p.user_id = (select auth.uid())
  where a.id = p_application and a.outcome = 'active';
  if v_org is null then raise exception 'Application not found' using errcode = '22023'; end if;

  if p_referee is null then
    if (select count(*) from public.referee_requests where application_id = p_application) >= 6 then
      raise exception 'You can add up to six referees' using errcode = '22023';
    end if;
    insert into public.referee_requests (org_id, application_id, referee_name, referee_email, referee_org, relationship, from_applicant)
    values (v_org, p_application, btrim(p_name), lower(btrim(p_email)), nullif(btrim(p_org), ''), nullif(btrim(p_relationship), ''), true)
    returning id into v_id;
  else
    update public.referee_requests
    set referee_name = btrim(p_name), referee_email = lower(btrim(p_email)),
        referee_org = nullif(btrim(p_org), ''), relationship = nullif(btrim(p_relationship), ''), updated_at = now()
    where id = p_referee and application_id = p_application and status = 'draft'
    returning id into v_id;
    if v_id is null then
      raise exception 'That referee has already been contacted, so it can’t be changed here' using errcode = '22023';
    end if;
  end if;
  return v_id;
end;
$$;

-- Remove one of the caller's own referees, only while HR hasn't asked them yet.
create or replace function public.remove_my_referee(p_referee uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.referee_requests r
  using public.applications a, public.people p
  where r.id = p_referee and r.status = 'draft'
    and a.id = r.application_id and a.outcome = 'active'
    and p.id = a.person_id and p.user_id = (select auth.uid());
  if not found then
    raise exception 'That referee has already been contacted, so it can’t be removed here' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.my_open_applications(), public.my_referees(),
  public.save_my_referee(uuid, uuid, text, text, text, text), public.remove_my_referee(uuid) from public, anon;
grant execute on function public.my_open_applications(), public.my_referees(),
  public.save_my_referee(uuid, uuid, text, text, text, text), public.remove_my_referee(uuid) to authenticated;
