-- References verify themselves when the referee sends them (owner's decision, 11 Dec 2026).
--
-- A reference with nothing to look into is marked verified the moment the referee submits it,
-- with no reviewer recorded. One that raises anything (a safeguarding concern, disciplinary
-- action, "would not employ again", or a skill rated poor) still waits for an HR manager or
-- owner, exactly as before. People signed in to the hub still cannot verify a reference unless
-- they are HR: the automatic route exists only inside submit_reference().

-- Nothing in the answers for HR to look into. Each answer must be there and say the right thing,
-- so a reply that leaves a question out is never treated as clean.
-- Keep the same as referenceFlags() in src/lib/reference-questions.ts.
create or replace function app.reference_clean(p_response jsonb)
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(p_response) = 'object'
    and p_response ->> 'safeguarding_concerns' = 'no'
    and p_response ->> 'disciplinary' = 'no'
    and p_response ->> 'would_reemploy' = 'yes'
    and not exists (
      select 1 from jsonb_each_text(p_response) answer
      where answer.key like 'skill\_%' and answer.value = 'Poor'),
    false);
$$;
revoke all on function app.reference_clean(jsonb) from public, anon, authenticated;

create or replace function app.guard_reference()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.token_hash is not null or new.response is not null then
      raise exception 'New references start as drafts';
    end if;
    return new;
  end if;
  if new.org_id <> old.org_id or new.application_id <> old.application_id then
    raise exception 'A reference cannot be moved';
  end if;
  if current_user in ('authenticated', 'anon') then
    if row(new.token_hash, new.token_expires_at, new.sent_at, new.response, new.received_at)
       is distinct from row(old.token_hash, old.token_expires_at, old.sent_at, old.response, old.received_at)
       or (new.status in ('sent','received') and new.status is distinct from old.status) then
      raise exception 'Reference responses can only be recorded through the referee link';
    end if;
  end if;
  if new.status in ('verified', 'concern') and new.status is distinct from old.status then
    -- Automatic: set by submit_reference() for a reference with nothing to look into. No reviewer.
    -- Signed-in people never reach the inner test (they cannot run app.reference_clean()).
    if new.status = 'verified' and old.status in ('sent', 'received')
       and current_user not in ('authenticated', 'anon', 'service_role') then
      if app.reference_clean(new.response) then
        new.reviewed_by := null;
        new.reviewed_at := now();
        return new;
      end if;
    end if;
    if not app.is_hr(new.org_id) then
      raise exception 'Only an HR manager or owner can review references' using errcode = '42501';
    end if;
    if old.status <> 'received' then
      raise exception 'A reference can only be reviewed once it has been received';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

create or replace function public.submit_reference(p_token text, p_response jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if p_token !~ '^[0-9a-f]{64}$' then return false; end if;
  if jsonb_typeof(p_response) <> 'object' or octet_length(p_response::text) > 20000 then
    raise exception 'Reference response is not valid';
  end if;
  select id into v_id from public.referee_requests
   where token_hash = extensions.digest(p_token, 'sha256')
     and status = 'sent' and token_expires_at > now()
   for update;
  if v_id is null then return false; end if;
  update public.referee_requests
     set response = p_response, received_at = now(),
         status = case when app.reference_clean(p_response) then 'verified' else 'received' end::public.reference_status,
         token_hash = null, token_expires_at = null   -- the link works once
   where id = v_id;
  return true;
end;
$$;
revoke all on function public.submit_reference(text, jsonb) from public;
grant execute on function public.submit_reference(text, jsonb) to anon, authenticated;

-- References already in and waiting with nothing to look into are verified the same way.
update public.referee_requests
   set status = 'verified'
 where status = 'received' and app.reference_clean(response);
