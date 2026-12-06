-- Onside Hub v2 — contracts, policies and e-signatures
--
-- * Templates are versioned and never edited: a change is a new version.
--   Contracts are text with {{placeholders}}; policies can be text or an uploaded PDF.
-- * Sending a document snapshots it: the database fills in the placeholders,
--   stores the exact text (or PDF reference) and its SHA-256 fingerprint, and
--   writes the statement each signer agrees to. Nothing about it can change later.
-- * The employee signs by typing their full name as it appears on their record.
--   Contracts are then countersigned by an HR manager or owner.
-- * Signing a contract ticks "Employee signature on the employment contract";
--   signing every policy sent ticks "Candidate signatures on the required policies".

create type public.template_kind as enum ('contract', 'policy');
create type public.signature_status as enum ('awaiting_employee', 'awaiting_employer', 'completed', 'declined', 'voided');

-- ---------------------------------------------------------------------------
-- Templates
-- ---------------------------------------------------------------------------
create table public.document_templates (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organisations (id) on delete cascade,
  family_id             uuid not null default gen_random_uuid(),  -- shared by all versions
  version               integer not null default 1,
  kind                  public.template_kind not null,
  title                 text not null check (char_length(title) between 1 and 160),
  body                  text check (char_length(body) between 1 and 100000),
  file_path             text unique,
  file_sha256           text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  requires_countersign  boolean not null,
  is_active             boolean not null default true,
  created_by            uuid references auth.users (id),
  created_at            timestamptz not null default now(),
  unique (org_id, id),
  unique (family_id, version),
  check ((body is null) <> (file_path is null)),
  check ((file_path is null) = (file_sha256 is null)),
  check (file_path is null or file_path like org_id::text || '/templates/%'),
  check (kind = 'policy' or body is not null)  -- contracts are always text with placeholders
);

create or replace function app.guard_template()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- A new version of an existing family continues its numbering and replaces it.
    select coalesce(max(t.version), 0) + 1 into new.version
      from public.document_templates t where t.family_id = new.family_id and t.org_id = new.org_id;
    update public.document_templates set is_active = false
     where family_id = new.family_id and org_id = new.org_id and is_active;
    new.created_by := auth.uid();
    new.created_at := now();
    new.is_active := true;
    return new;
  end if;
  -- Only switching a template on or off is allowed; the content is fixed.
  if row(new.org_id, new.family_id, new.version, new.kind, new.title, new.body, new.file_path,
         new.file_sha256, new.requires_countersign, new.created_by, new.created_at)
     is distinct from row(old.org_id, old.family_id, old.version, old.kind, old.title, old.body, old.file_path,
         old.file_sha256, old.requires_countersign, old.created_by, old.created_at) then
    raise exception 'Templates can’t be edited. Save a new version instead';
  end if;
  return new;
end;
$$;
create trigger templates_guard before insert or update on public.document_templates
  for each row execute function app.guard_template();
create trigger templates_audit after insert or update on public.document_templates
  for each row execute function audit.record();

alter table public.document_templates enable row level security;
create policy templates_hr_read on public.document_templates for select to authenticated using (app.is_hr(org_id));
create policy templates_hr_insert on public.document_templates for insert to authenticated with check (app.is_hr(org_id));
create policy templates_hr_update on public.document_templates for update to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));

-- ---------------------------------------------------------------------------
-- Signature requests (one document sent to one person)
-- ---------------------------------------------------------------------------
create table public.signature_requests (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null,
  person_id             uuid not null,
  application_id        uuid,
  template_id           uuid not null,
  kind                  public.template_kind not null,
  title                 text not null,
  version               integer not null,
  legal_entity          text not null,
  body                  text,
  file_path             text,
  document_sha256       text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  requires_countersign  boolean not null,
  employee_intent       text not null,
  employer_intent       text,
  status                public.signature_status not null default 'awaiting_employee',
  sent_by               uuid references auth.users (id),
  sent_at               timestamptz not null default now(),
  employee_name         text,
  employee_user_id      uuid references auth.users (id),
  employee_signed_at    timestamptz,
  employee_ip           text check (char_length(employee_ip) <= 64),
  employee_user_agent   text check (char_length(employee_user_agent) <= 300),
  employer_name         text,
  employer_user_id      uuid references auth.users (id),
  employer_signed_at    timestamptz,
  closed_reason         text check (char_length(closed_reason) <= 500),
  closed_by             uuid references auth.users (id),
  closed_at             timestamptz,
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade,
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete set null (application_id),
  foreign key (org_id, template_id) references public.document_templates (org_id, id)
);
create index signature_requests_person_idx on public.signature_requests (person_id, sent_at desc);

create trigger signature_requests_audit after insert or update on public.signature_requests
  for each row execute function audit.record();

alter table public.signature_requests enable row level security;
create policy signatures_read on public.signature_requests for select to authenticated
  using (app.is_hr(org_id) or app.is_self(person_id));
-- No insert/update/delete for users at all: everything goes through the functions below.
revoke insert, update, delete on public.signature_requests from authenticated, anon;
revoke delete on public.document_templates from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------
create or replace function app.normalise_name(p text)
returns text language sql immutable set search_path = ''
as $$ select lower(regexp_replace(trim(normalize(coalesce(p, ''), NFKC)), '\s+', ' ', 'g')); $$;

-- Placeholders filled in automatically from the person and club records.
create or replace function app.auto_fields(p_person uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', p.first_name || ' ' || p.last_name,
    'firstName', p.first_name,
    'lastName', p.last_name,
    'club', o.name,
    'today', to_char(now() at time zone 'Europe/London', 'FMDD Month YYYY'))
  from public.people p join public.organisations o on o.id = p.org_id
  where p.id = p_person;
$$;

/** HR sends a template to a person. Returns the new request id. */
create or replace function public.send_document(
  p_template uuid, p_person uuid, p_application uuid, p_fields jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t public.document_templates;
  v_fields jsonb;
  v_key text;
  v_value text;
  v_body text;
  v_missing text[];
  v_sha text;
  v_entity text;
  v_document text;
  v_id uuid;
begin
  select * into t from public.document_templates where id = p_template;
  if not found or not app.is_hr(t.org_id) then
    raise exception 'Only an HR manager or owner can send documents' using errcode = '42501';
  end if;
  if not t.is_active then raise exception 'That template has been replaced by a newer version'; end if;
  if not exists (select 1 from public.people where id = p_person and org_id = t.org_id) then
    raise exception 'Person not found';
  end if;
  if p_application is not null and not exists (
    select 1 from public.applications where id = p_application and person_id = p_person) then
    raise exception 'Application not found';
  end if;
  if exists (select 1 from public.signature_requests r
             where r.person_id = p_person and r.template_id in
                   (select id from public.document_templates where family_id = t.family_id)
               and r.status in ('awaiting_employee', 'awaiting_employer')) then
    raise exception 'This document is already waiting to be signed';
  end if;

  if jsonb_typeof(coalesce(p_fields, '{}')) <> 'object' then raise exception 'Invalid fields'; end if;
  v_fields := coalesce(p_fields, '{}') || app.auto_fields(p_person);   -- record values win

  if t.body is not null then
    v_body := t.body;
    for v_key, v_value in select * from jsonb_each_text(v_fields) loop
      if char_length(v_value) > 500 or v_value like '%{{%' then
        raise exception 'The value for % is too long or not allowed', v_key;
      end if;
      v_body := replace(v_body, '{{' || v_key || '}}', trim(v_value));
    end loop;
    select array_agg(distinct m[1]) into v_missing from regexp_matches(v_body, '\{\{(\w+)\}\}', 'g') m;
    if v_missing is not null then
      raise exception 'Fill in: %', array_to_string(v_missing, ', ');
    end if;
    v_sha := encode(extensions.digest(convert_to(v_body, 'UTF8'), 'sha256'), 'hex');
  else
    v_sha := t.file_sha256;
  end if;

  select name into v_entity from public.organisations where id = t.org_id;
  v_document := format('%s (version %s, SHA-256 %s)', t.title, t.version, v_sha);

  insert into public.signature_requests (
    org_id, person_id, application_id, template_id, kind, title, version, legal_entity,
    body, file_path, document_sha256, requires_countersign, employee_intent, employer_intent, sent_by)
  values (
    t.org_id, p_person, p_application, t.id, t.kind, t.title, t.version, v_entity,
    v_body, t.file_path, v_sha, t.requires_countersign,
    case when t.kind = 'contract'
      then format('I have had the opportunity to read and download %s. I agree to its terms with %s and intend my typed full name to be my electronic signature.', v_document, v_entity)
      else format('I have read and understood %s from %s, agree to follow it, and intend my typed full name to be my electronic signature.', v_document, v_entity)
    end,
    case when t.requires_countersign
      then format('I am authorised to sign for %s. I have read %s, agree to its terms for the employer, and intend my typed full name to be my electronic signature.', v_entity, v_document)
    end,
    auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Ticks the matching recruitment step when the paperwork is complete.
create or replace function app.complete_paperwork_tasks(p_request public.signature_requests)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_request.application_id is null then return; end if;
  if p_request.kind = 'contract' then
    update public.application_tasks set status = 'done'
     where application_id = p_request.application_id and key = 'contract_complete' and status <> 'done';
  elsif not exists (select 1 from public.signature_requests r
                    where r.application_id = p_request.application_id and r.kind = 'policy'
                      and r.status in ('awaiting_employee', 'awaiting_employer')) then
    update public.application_tasks set status = 'done'
     where application_id = p_request.application_id and key = 'employment_policies' and status <> 'done';
  end if;
end;
$$;

/**
 * Sign a document. The employee signs first (typing the name on their record);
 * an HR manager or owner then countersigns if the document needs it.
 */
create or replace function public.sign_document(
  p_request uuid, p_name text, p_intent_accepted boolean, p_ip text default null, p_user_agent text default null)
returns public.signature_status
language plpgsql security definer set search_path = ''
as $$
declare
  r public.signature_requests;
  v_person public.people;
begin
  select * into r from public.signature_requests where id = p_request for update;
  if not found or not (app.is_self(r.person_id) or app.is_hr(r.org_id)) then
    raise exception 'Document not found' using errcode = '42501';
  end if;
  if p_intent_accepted is not true then raise exception 'Confirm the statement before signing'; end if;

  if r.status = 'awaiting_employee' and app.is_self(r.person_id) then
    select * into v_person from public.people where id = r.person_id;
    if app.normalise_name(p_name) <> app.normalise_name(v_person.first_name || ' ' || v_person.last_name) then
      raise exception 'Type your full name exactly as it appears on your record: % %', v_person.first_name, v_person.last_name;
    end if;
    update public.signature_requests
       set employee_name = trim(p_name), employee_user_id = auth.uid(), employee_signed_at = now(),
           employee_ip = left(p_ip, 64), employee_user_agent = left(p_user_agent, 300),
           status = case when requires_countersign then 'awaiting_employer'::public.signature_status
                         else 'completed'::public.signature_status end
     where id = r.id
    returning * into r;

  elsif r.status = 'awaiting_employer' and app.is_hr(r.org_id) then
    if r.employee_user_id = auth.uid() then
      raise exception 'Someone else must sign for the employer';
    end if;
    if char_length(trim(coalesce(p_name, ''))) < 3 then raise exception 'Type your full name'; end if;
    update public.signature_requests
       set employer_name = trim(p_name), employer_user_id = auth.uid(), employer_signed_at = now(),
           status = 'completed'
     where id = r.id
    returning * into r;

  else
    raise exception 'This document isn''t waiting for your signature' using errcode = '42501';
  end if;

  if r.status = 'completed' then perform app.complete_paperwork_tasks(r); end if;
  return r.status;
end;
$$;

-- The employee declines to sign (e.g. something in it is wrong).
create or replace function public.decline_document(p_request uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.signature_requests
     set status = 'declined', closed_reason = left(trim(coalesce(p_reason, '')), 500), closed_by = auth.uid(), closed_at = now()
   where id = p_request and status = 'awaiting_employee' and app.is_self(person_id);
  if not found then raise exception 'This document isn''t waiting for your signature' using errcode = '42501'; end if;
end;
$$;

-- HR withdraws a document (sent in error, or replaced). Signed copies stay on record.
create or replace function public.void_document(p_request uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_org uuid;
begin
  select org_id into v_org from public.signature_requests where id = p_request;
  if v_org is null or not app.is_hr(v_org) then
    raise exception 'Only an HR manager or owner can withdraw documents' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason'; end if;
  update public.signature_requests
     set status = 'voided', closed_reason = left(trim(p_reason), 500), closed_by = auth.uid(), closed_at = now()
   where id = p_request and status <> 'voided';
end;
$$;

revoke all on function public.send_document(uuid, uuid, uuid, jsonb),
  public.sign_document(uuid, text, boolean, text, text),
  public.decline_document(uuid, text), public.void_document(uuid, text) from public, anon;
grant execute on function public.send_document(uuid, uuid, uuid, jsonb),
  public.sign_document(uuid, text, boolean, text, text),
  public.decline_document(uuid, text), public.void_document(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Policy PDFs (private bucket, <org_id>/templates/<uuid>.pdf)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('club-documents', 'club-documents', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

create policy club_docs_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'club-documents'
              and (storage.foldername(name))[2] = 'templates'
              and app.is_hr(app.try_uuid((storage.foldername(name))[1])));
-- HR can open their club's files; a person can open a file they've been sent to sign.
create policy club_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'club-documents'
         and (app.is_hr(app.try_uuid((storage.foldername(name))[1]))
              or exists (select 1 from public.signature_requests r
                         where r.file_path = name and app.is_self(r.person_id))));
