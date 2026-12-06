-- The vault: identity, right-to-work, DBS and screening documents
-- (app.restricted_document()) were already HR-only. Now opening or deleting one also
-- needs the authenticator code to have been entered in the last 10 minutes, and every
-- opening of any staff document is logged.
--
--   app.recent_mfa()        true when the session's TOTP verification is recent
--                           (the "amr" claim Supabase Auth puts in the session token)
--   vault policies          RESTRICTIVE: they add to the existing rules, never replace them
--   document_opens          who opened which document, when (HR can read; nobody can edit)
--   log_document_open()     the only way to write document_opens; also re-checks access

create or replace function app.recent_mfa(p_minutes integer default 10)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) e
    where e ->> 'method' = 'totp'
      and (e ->> 'timestamp') ~ '^\d+$'
      and (e ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - p_minutes * 60);
$$;
grant execute on function app.recent_mfa(integer) to authenticated;

-- Files: a vault file can only be read or deleted with a recent code.
create policy people_docs_vault_read on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'people-documents'
         or app.recent_mfa()
         or not exists (select 1 from public.documents d
                        where d.storage_path = name and app.restricted_document(d.kind)));
create policy people_docs_vault_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'people-documents'
         or app.recent_mfa()
         or not exists (select 1 from public.documents d
                        where d.storage_path = name and app.restricted_document(d.kind)));

-- Records: removing a vault document needs a recent code too.
create policy documents_vault_delete on public.documents as restrictive for delete to authenticated
  using (not app.restricted_document(kind) or app.recent_mfa());

-- ---------------------------------------------------------------------------
-- Who opened what
-- ---------------------------------------------------------------------------
-- No foreign key to documents: the log must outlive a deleted document.
create table public.document_opens (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  person_id    uuid not null,
  document_id  uuid not null,
  kind         public.document_kind not null,
  opened_by    uuid not null references auth.users (id),
  opened_at    timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create index document_opens_doc_idx on public.document_opens (document_id, opened_at desc);
create index document_opens_org_idx on public.document_opens (org_id, opened_at desc);

alter table public.document_opens enable row level security;
create policy document_opens_hr_read on public.document_opens for select to authenticated
  using (app.is_hr(org_id));
revoke insert, update, delete on public.document_opens from authenticated, anon;

create trigger document_opens_audit after insert or update or delete on public.document_opens
  for each row execute function audit.record();

-- Called just before a document is opened. Refuses (and so the file isn't opened)
-- when the caller couldn't read it, or it's in the vault without a recent code.
create or replace function public.log_document_open(p_document uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_doc public.documents;
begin
  select * into v_doc from public.documents where id = p_document;
  if v_doc.id is null
     or not (app.is_hr(v_doc.org_id)
             or (app.is_recruiter(v_doc.org_id) and not app.restricted_document(v_doc.kind))) then
    raise exception 'Document not found' using errcode = '42501';
  end if;
  if app.restricted_document(v_doc.kind) and not app.recent_mfa() then
    raise exception 'Enter your authenticator code to open the vault' using errcode = '42501';
  end if;
  insert into public.document_opens (org_id, person_id, document_id, kind, opened_by)
  values (v_doc.org_id, v_doc.person_id, v_doc.id, v_doc.kind, auth.uid());
end;
$$;
revoke all on function public.log_document_open(uuid) from public, anon;
grant execute on function public.log_document_open(uuid) to authenticated;
