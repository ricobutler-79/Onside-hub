-- Candidates whose background checks go through Zinc aren't asked to upload ID or right to work:
-- Zinc collects and checks those itself. The portal learns only whether such a check exists.
drop function if exists public.my_open_applications();
create function public.my_open_applications()
returns table (application_id uuid, club_name text, references_needed int, zinc_check boolean)
language sql stable security definer set search_path = ''
as $$
  select a.id, o.name, o.required_references::int,
         exists (select 1 from public.screening_requests s
                 where s.org_id = a.org_id and s.person_id = a.person_id and s.status::text <> 'cancelled')
  from public.applications a
  join public.people p on p.id = a.person_id and p.user_id = (select auth.uid())
  join public.organisations o on o.id = a.org_id
  where a.outcome = 'active';
$$;
revoke all on function public.my_open_applications() from public, anon;
grant execute on function public.my_open_applications() to authenticated;
