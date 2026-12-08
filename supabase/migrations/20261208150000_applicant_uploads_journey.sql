-- New starter journey: applicants send their own CV, ID, right-to-work evidence and
-- qualifications from the portal; HR accepts each file or sends it back; and the journey is
-- measured so HR can see where everyone is, who is stuck and how long each stage takes.
--
-- Nothing existing is loosened. HR/recruiter access to documents is unchanged, the vault still
-- needs a recent authenticator code to open ID and right-to-work files, and accepting a file
-- never verifies a check (that stays a separate HR step, or Zinc).
--
-- DBS certificates are deliberately NOT something an applicant can upload: the hub records the
-- certificate number, issue date and decision instead of keeping a copy.

alter type public.document_kind add value if not exists 'cv';

-- Kinds an applicant may send themselves. Compared as text so the new 'cv' value can be used
-- in the same migration that adds it.
create or replace function app.applicant_document(p_kind public.document_kind)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind::text in ('cv', 'identity', 'right_to_work', 'qualification'); $$;

-- Is this person the signed-in applicant's own record, in this club?
create or replace function app.own_person_in(p_org uuid, p_person uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.people p
                 where p.id = p_person and p.org_id = p_org and p.user_id = auth.uid());
$$;
grant execute on function app.applicant_document(public.document_kind), app.own_person_in(uuid, uuid) to authenticated;

alter table public.documents
  add column from_applicant boolean not null default false,
  add column review_status  text check (review_status in ('waiting', 'accepted', 'returned')),
  add column review_note    text check (char_length(review_note) <= 500),
  add column reviewed_by    uuid references auth.users (id),
  add column reviewed_at    timestamptz,
  add constraint documents_review_shape check (from_applicant = (review_status is not null));
create index documents_review_idx on public.documents (org_id, review_status) where from_applicant;

-- Decides, on the way in, whether a document is an applicant's own upload. The caller can't
-- choose: staff uploads never carry a review, applicant uploads always start as "waiting".
create or replace function app.guard_document_upload()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if app.is_recruiter(new.org_id) or auth.uid() is null then
    new.from_applicant := false;
    new.review_status := null; new.review_note := null; new.reviewed_by := null; new.reviewed_at := null;
    return new;
  end if;

  if not app.own_person_in(new.org_id, new.person_id) or not app.applicant_document(new.kind) then
    raise exception 'You can''t add this document';
  end if;
  if (select count(*) from public.documents d
      where d.person_id = new.person_id and d.from_applicant and d.review_status = 'waiting') >= 12 then
    raise exception 'We have plenty to look at for now. We''ll check what you''ve sent before you add more';
  end if;
  new.from_applicant := true;
  new.review_status := 'waiting';
  new.review_note := null; new.reviewed_by := null; new.reviewed_at := null;
  new.uploaded_by := auth.uid();
  new.uploaded_at := now();
  return new;
end;
$$;
create trigger documents_guard_upload before insert on public.documents
  for each row execute function app.guard_document_upload();

-- Applicants: add their own files of the allowed kinds, and see only what they sent themselves.
create policy documents_insert_self on public.documents for insert to authenticated
  with check (app.own_person_in(org_id, person_id) and app.applicant_document(kind));
create policy documents_read_self on public.documents for select to authenticated
  using (from_applicant and uploaded_by = auth.uid() and app.is_self(person_id));

-- Storage: an applicant may put a file in their own folder (org/person/...). They get no read
-- or delete on the bucket, so they can't open or remove anything once it is sent.
create policy people_docs_upload_self on storage.objects for insert to authenticated
  with check (bucket_id = 'people-documents'
              and app.own_person_in(app.try_uuid((storage.foldername(name))[1]),
                                    app.try_uuid((storage.foldername(name))[2])));

/**
 * HR's decision on a file an applicant sent: accepted, or returned with a note saying what is
 * needed instead. Recruiters can decide on CVs and qualifications; ID and right-to-work files
 * are HR only, the same as opening them. This never changes a check.
 */
create or replace function public.review_applicant_file(p_document uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_doc public.documents;
begin
  select * into v_doc from public.documents where id = p_document;
  if not found or not v_doc.from_applicant
     or not (app.is_hr(v_doc.org_id) or (app.is_recruiter(v_doc.org_id) and not app.restricted_document(v_doc.kind))) then
    raise exception 'File not found';
  end if;
  if p_decision is null or p_decision not in ('accepted', 'returned') then raise exception 'Choose accept or send back'; end if;
  if p_decision = 'returned' and coalesce(btrim(p_note), '') = '' then
    raise exception 'Say what you need instead, so the applicant knows what to send';
  end if;
  update public.documents
     set review_status = p_decision, review_note = nullif(btrim(p_note), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_document;
end;
$$;
revoke all on function public.review_applicant_file(uuid, text, text) from public, anon;
grant execute on function public.review_applicant_file(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Reminders sent to applicants (so nobody is nudged twice in a day, and HR can see when)
-- ---------------------------------------------------------------------------
create table public.applicant_nudges (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  application_id  uuid not null,
  sent_by         uuid references auth.users (id) default auth.uid(),
  sent_at         timestamptz not null default now(),
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete cascade
);
create index applicant_nudges_idx on public.applicant_nudges (org_id, application_id, sent_at desc);
alter table public.applicant_nudges enable row level security;
create policy nudges_read on public.applicant_nudges for select to authenticated using (app.is_recruiter(org_id));
create policy nudges_insert on public.applicant_nudges for insert to authenticated
  with check (app.is_recruiter(org_id) and sent_by = auth.uid());
create trigger nudges_audit after insert or update or delete on public.applicant_nudges
  for each row execute function audit.record();
grant select, insert on public.applicant_nudges to authenticated;

/**
 * The journey of every active or hired application in a club, for the recruitment page: the dates each
 * milestone was reached, what is waiting, and when anything last happened. Recruiters and HR
 * only. It returns dates and counts, never the contents of a form or file.
 */
create or replace function public.recruitment_journey(p_org uuid)
returns table (
  application_id uuid, outcome text, invited_at timestamptz, opened_at timestamptz, form_status text,
  form_submitted_at timestamptz, form_accepted_at timestamptz,
  files_waiting int, files_accepted int, files_returned int, kinds_sent text[], first_file_at timestamptz,
  to_sign int, signed int, cleared_at timestamptz, last_activity_at timestamptz, last_nudged_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.outcome::text,
    f.created_at,
    case when f.id is not null then u.last_sign_in_at end,
    f.status::text,
    f.submitted_at,
    case when f.status::text = 'accepted' then f.reviewed_at end,
    coalesce(d.waiting, 0), coalesce(d.accepted, 0), coalesce(d.returned, 0), coalesce(d.kinds, '{}'), d.first_at,
    coalesce(s.to_sign, 0), coalesce(s.signed, 0),
    a.start_approved_at,
    greatest(a.created_at, f.updated_at, d.last_at, s.last_at, u.last_sign_in_at),
    n.last_at
  from public.applications a
  join public.people p on p.id = a.person_id
  left join public.application_forms f on f.application_id = a.id
  left join auth.users u on u.id = p.user_id
  left join lateral (
    select count(*) filter (where x.review_status = 'waiting')::int as waiting,
           count(*) filter (where x.review_status = 'accepted')::int as accepted,
           count(*) filter (where x.review_status = 'returned')::int as returned,
           array_agg(distinct x.kind::text) filter (where x.review_status <> 'returned') as kinds,
           min(x.uploaded_at) as first_at, max(greatest(x.uploaded_at, x.reviewed_at)) as last_at
    from public.documents x where x.person_id = a.person_id and x.from_applicant
  ) d on true
  left join lateral (
    select count(*) filter (where r.status::text = 'awaiting_employee')::int as to_sign,
           count(*) filter (where r.employee_signed_at is not null)::int as signed,
           max(greatest(r.sent_at, r.employee_signed_at)) as last_at
    from public.signature_requests r where r.person_id = a.person_id and r.status::text <> 'voided'
  ) s on true
  left join lateral (
    select max(g.sent_at) as last_at from public.applicant_nudges g where g.application_id = a.id
  ) n on true
  where a.org_id = p_org and a.outcome::text in ('active', 'hired') and app.is_recruiter(p_org);
$$;
revoke all on function public.recruitment_journey(uuid) from public, anon;
grant execute on function public.recruitment_journey(uuid) to authenticated;
