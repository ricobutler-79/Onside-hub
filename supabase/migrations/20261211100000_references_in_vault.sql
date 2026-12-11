-- References are kept with a person's secure documents (the vault): HR only, with a recent
-- authenticator code, and every opening recorded, the same as ID, DBS and background check reports.
--
-- A reference is not a stored file: its PDF is drawn from the answers on the referee request each
-- time. log_reference_open() is the gate the vault route calls first, and the only writer of
-- document_opens for references (document_id holds the referee request's id, kind 'reference').
create or replace function public.log_reference_open(p_reference uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_person uuid;
begin
  select r.org_id, a.person_id into v_org, v_person
    from public.referee_requests r
    join public.applications a on a.id = r.application_id and a.org_id = r.org_id
   where r.id = p_reference and r.response is not null;
  if v_org is null or not app.is_hr(v_org) then
    raise exception 'Reference not found' using errcode = '42501';
  end if;
  if not app.recent_mfa() then
    raise exception 'Enter your authenticator code to open the vault' using errcode = '42501';
  end if;
  insert into public.document_opens (org_id, person_id, document_id, kind, opened_by)
  values (v_org, v_person, p_reference, 'reference', auth.uid());
end;
$$;
revoke all on function public.log_reference_open(uuid) from public, anon;
grant execute on function public.log_reference_open(uuid) to authenticated;
