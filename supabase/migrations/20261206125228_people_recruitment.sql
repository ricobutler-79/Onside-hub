-- Onside Hub v2 — People & safer recruitment
--
-- Who can do what (all enforced here in the database, not just in the pages):
--   recruiter   : people, vacancies, applications, non-vetting tasks, reference requests,
--                 upload documents, read non-identity documents
--   hr_manager  : everything a recruiter can, plus verify checks, vetting & safeguarding
--                 tasks, safeguarding declarations, identity/RTW/DBS documents, approve starts
--   owner       : everything an HR manager can, plus team management
--   staff       : read their own person record and check statuses
-- Admin roles only count after two-step sign-in (see app.has_role).

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.person_status as enum ('applicant', 'active', 'left');
create type public.work_area as enum ('school_coaching', 'wraparound', 'non_teaching');
create type public.check_type as enum (
  'scope', 'identity', 'right_to_work', 'dbs', 'barred_list', 'references',
  'employment_history', 'qualifications', 'overseas', 'disqualification',
  'safeguarding_training', 'first_aid');
create type public.check_status as enum ('pending', 'requested', 'verified', 'needs_action', 'not_required');
create type public.recruitment_stage as enum (
  'enquiry', 'shortlisting', 'references', 'interview_one', 'pre_practical', 'practical',
  'conditional_offer', 'vetting', 'contract', 'starter_meeting', 'admin_setup', 'probation');
create type public.application_outcome as enum ('active', 'on_hold', 'hired', 'rejected', 'withdrawn');
create type public.task_queue as enum (
  'recruitment', 'interview', 'vetting', 'safeguarding', 'people', 'payroll', 'training', 'line_manager');
create type public.task_status as enum ('todo', 'in_progress', 'done', 'not_applicable');
create type public.task_result as enum ('pending', 'pass', 'hold', 'decline');
create type public.reference_status as enum ('draft', 'sent', 'received', 'verified', 'concern');
create type public.document_kind as enum (
  'identity', 'right_to_work', 'dbs', 'qualification', 'reference', 'contract', 'training',
  'screening_report', 'other');

-- Checks that can never be marked "not required" for people working with children.
create or replace function app.mandatory_check(p_type public.check_type)
returns boolean language sql immutable set search_path = ''
as $$ select p_type in ('scope','identity','right_to_work','dbs','barred_list','references','safeguarding_training'); $$;

-- Documents only HR managers and owners may open.
create or replace function app.restricted_document(p_kind public.document_kind)
returns boolean language sql immutable set search_path = ''
as $$ select p_kind in ('identity','right_to_work','dbs','screening_report'); $$;

-- Display names used in messages raised by the database (match src/lib/labels.ts).
create or replace function app.check_label(p_type public.check_type)
returns text language sql immutable set search_path = ''
as $$
  select case p_type
    when 'scope' then 'Role & requirements'
    when 'identity' then 'Identity'
    when 'right_to_work' then 'Right to work'
    when 'dbs' then 'DBS'
    when 'barred_list' then 'Children''s barred list'
    when 'references' then 'References'
    when 'employment_history' then 'Employment history'
    when 'qualifications' then 'Qualifications'
    when 'overseas' then 'Overseas checks'
    when 'disqualification' then 'Disqualification'
    when 'safeguarding_training' then 'Safeguarding training'
    when 'first_aid' then 'Paediatric first aid'
  end;
$$;

create or replace function app.try_uuid(p text)
returns uuid language plpgsql immutable set search_path = ''
as $$ begin return p::uuid; exception when others then return null; end; $$;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.people (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations (id) on delete cascade,
  first_name  text not null check (char_length(first_name) between 1 and 80),
  last_name   text not null check (char_length(last_name) between 1 and 80),
  email       text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone       text check (phone is null or char_length(phone) <= 30),
  status      public.person_status not null default 'applicant',
  work_area   public.work_area,
  setting     text check (setting is null or char_length(setting) <= 80),
  start_date  date,
  user_id     uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, id)
);
create index people_org_idx on public.people (org_id, last_name, first_name);
create unique index people_email_per_org on public.people (org_id, lower(email)) where email is not null;

-- ---------------------------------------------------------------------------
-- Vetting checks — one row per person per check type, created automatically
-- ---------------------------------------------------------------------------
create table public.checks (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  person_id    uuid not null,
  type         public.check_type not null,
  status       public.check_status not null default 'pending',
  checked_on   date,
  method       text check (method is null or char_length(method) <= 200),
  reference    text check (reference is null or char_length(reference) <= 120),
  review_on    date,
  notes        text check (notes is null or char_length(notes) <= 2000),
  verified_by  uuid references auth.users (id),
  verified_at  timestamptz,
  updated_at   timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade,
  unique (person_id, type)
);
create index checks_org_idx on public.checks (org_id, type, status);

-- ---------------------------------------------------------------------------
-- Vacancies and applications
-- ---------------------------------------------------------------------------
create table public.vacancies (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organisations (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  work_area   public.work_area not null,
  setting     text check (setting is null or char_length(setting) <= 80),
  is_open     boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, id)
);

create table public.applications (
  id                      uuid primary key default gen_random_uuid(),
  org_id                  uuid not null,
  person_id               uuid not null,
  vacancy_id              uuid,
  stage                   public.recruitment_stage not null default 'enquiry',
  outcome                 public.application_outcome not null default 'active',
  start_approved_at       timestamptz,
  start_approved_by       uuid references auth.users (id),
  approval_revoked_reason text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade,
  foreign key (org_id, vacancy_id) references public.vacancies (org_id, id)
);
create index applications_org_idx on public.applications (org_id, outcome, stage);

-- The standard safer-recruitment task list, copied onto each new application.
create table public.task_templates (
  key                    text primary key,
  position               smallint not null unique,
  title                  text not null,
  stage                  public.recruitment_stage not null,
  queue                  public.task_queue not null,
  required_before_start  boolean not null,
  waivable               boolean not null,
  decision               boolean not null default false
);

insert into public.task_templates (position, key, title, stage, queue, required_before_start, waivable, decision) values
  ( 1, 'application_pack',        'Send application pack & sign-up link',                          'enquiry',           'recruitment',  false, true,  false),
  ( 2, 'application_received',    'Review the completed application',                              'enquiry',           'recruitment',  true,  false, false),
  ( 3, 'shortlist_decision',      'Record the shortlisting decision',                              'shortlisting',      'recruitment',  true,  true,  true),
  ( 4, 'references_requested',    'Obtain and verify the required references',                     'references',        'recruitment',  true,  false, false),
  ( 5, 'interview_invitation',    'Set interview date & arrangements',                             'interview_one',     'recruitment',  false, true,  false),
  ( 6, 'interview_one',           'Complete and review the phase 1 interview',                     'interview_one',     'interview',    true,  true,  true),
  ( 7, 'original_documents',      'Review qualification evidence',                                 'interview_one',     'vetting',      true,  true,  false),
  ( 8, 'safeguarding_declaration','Review the safeguarding declaration with HR',                   'interview_one',     'safeguarding', true,  false, false),
  ( 9, 'safeguarding_assessment', 'Complete the safeguarding assessment',                          'interview_one',     'safeguarding', true,  true,  false),
  (10, 'practical_plan',          'Confirm the practical format and safeguarding arrangements',    'pre_practical',     'safeguarding', true,  true,  false),
  (11, 'practical_assessment',    'Complete and review the phase 2 practical',                     'practical',         'interview',    true,  true,  true),
  (12, 'employee_file',           'Prepare the employee file',                                     'conditional_offer', 'people',       true,  true,  false),
  (13, 'conditional_offer',       'Record the approved conditional offer',                         'conditional_offer', 'recruitment',  true,  true,  false),
  (14, 'dbs_application',         'Complete the applicable DBS application process',               'vetting',           'vetting',      true,  true,  false),
  (15, 'dbs_follow_up',           'Complete DBS processing and follow-up',                         'vetting',           'vetting',      true,  true,  false),
  (16, 'vetting_review',          'Review the returned vetting evidence',                          'vetting',           'vetting',      true,  false, false),
  (17, 'suitability_review',      'Resolve any suitability concerns through the authorised review','vetting',           'safeguarding', true,  true,  true),
  (18, 'contract_complete',       'Employee signature on the employment contract',                 'contract',          'people',       true,  false, false),
  (19, 'employment_policies',     'Candidate signatures on the required employment policies',      'contract',          'people',       true,  false, false),
  (20, 'kcsie_training',          'Verify KCSIE training completion',                              'starter_meeting',   'training',     true,  false, false),
  (21, 'allergy_training',        'Verify Allergy and Anaphylaxis training completion',            'starter_meeting',   'training',     true,  false, false),
  (22, 'starter_meeting',         'Complete the starter meeting',                                  'starter_meeting',   'line_manager', true,  true,  false),
  (23, 'photo_uniform',           'Arrange staff photo and uniform',                               'starter_meeting',   'people',       false, true,  false),
  (24, 'handbook_health_safety',  'Confirm handbook, health and safety and policy acknowledgements','starter_meeting',   'training',     true,  true,  false),
  (25, 'hours_start_probation',   'Confirm start date, hours and the approved probation arrangements','starter_meeting','people',       true,  true,  false),
  (26, 'payroll_setup',           'Confirm payroll setup using the current starter process',       'admin_setup',       'payroll',      false, true,  false),
  (27, 'central_record',          'Review the central record and applicable DBS register',         'admin_setup',       'vetting',      true,  false, false),
  (28, 'hr_system_setup',         'Confirm the HR record has been created',                        'admin_setup',       'people',       true,  true,  false),
  (29, 'induction',               'Complete the role-specific induction',                          'admin_setup',       'training',     true,  true,  false),
  (30, 'probation_review',        'Complete the probation review and record the decision',         'probation',         'line_manager', false, true,  true);

create table public.application_tasks (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null,
  application_id         uuid not null,
  key                    text not null references public.task_templates (key),
  position               smallint not null,
  title                  text not null,
  stage                  public.recruitment_stage not null,
  queue                  public.task_queue not null,
  required_before_start  boolean not null,
  waivable               boolean not null,
  decision               boolean not null,
  status                 public.task_status not null default 'todo',
  result                 public.task_result not null default 'pending',
  due_on                 date,
  assignee               uuid references auth.users (id),
  note                   text check (note is null or char_length(note) <= 4000),
  completed_by           uuid references auth.users (id),
  completed_at           timestamptz,
  updated_at             timestamptz not null default now(),
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete cascade,
  unique (application_id, key)
);
create index application_tasks_queue_idx on public.application_tasks (org_id, queue, status);

-- ---------------------------------------------------------------------------
-- References (named referee_requests: "references" is a reserved word)
-- ---------------------------------------------------------------------------
create table public.referee_requests (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  application_id    uuid not null,
  referee_name      text not null check (char_length(referee_name) between 1 and 120),
  referee_email     text not null check (char_length(referee_email) <= 254 and referee_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  referee_org       text check (referee_org is null or char_length(referee_org) <= 120),
  relationship      text check (relationship is null or char_length(relationship) <= 120),
  status            public.reference_status not null default 'draft',
  token_hash        bytea,
  token_expires_at  timestamptz,
  sent_at           timestamptz,
  response          jsonb,
  received_at       timestamptz,
  review_notes      text check (review_notes is null or char_length(review_notes) <= 4000),
  reviewed_by       uuid references auth.users (id),
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete cascade
);
create unique index referee_requests_token_idx on public.referee_requests (token_hash) where token_hash is not null;

-- ---------------------------------------------------------------------------
-- Safeguarding declarations — HR managers and owners only
-- ---------------------------------------------------------------------------
create table public.safeguarding_declarations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  application_id  uuid not null unique,
  has_disclosure  boolean not null,
  details         text check (details is null or char_length(details) <= 8000),
  declared_on     date not null,
  recorded_by     uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Documents (file metadata; files live in the private "people-documents" bucket
-- at <org_id>/<person_id>/<uuid>)
-- ---------------------------------------------------------------------------
create table public.documents (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  person_id     uuid not null,
  kind          public.document_kind not null,
  storage_path  text not null unique,
  file_name     text not null check (char_length(file_name) between 1 and 200),
  mime_type     text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/heic')),
  size_bytes    integer not null check (size_bytes between 1 and 10485760),
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by   uuid references auth.users (id),
  uploaded_at   timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade,
  check (storage_path like org_id::text || '/' || person_id::text || '/%')
);

-- ---------------------------------------------------------------------------
-- Triggers: defaults, rules and audit
-- ---------------------------------------------------------------------------
create trigger people_touch before update on public.people for each row execute function app.touch_updated_at();
create trigger checks_touch before update on public.checks for each row execute function app.touch_updated_at();
create trigger vacancies_touch before update on public.vacancies for each row execute function app.touch_updated_at();
create trigger applications_touch before update on public.applications for each row execute function app.touch_updated_at();
create trigger tasks_touch before update on public.application_tasks for each row execute function app.touch_updated_at();
create trigger refs_touch before update on public.referee_requests for each row execute function app.touch_updated_at();
create trigger decl_touch before update on public.safeguarding_declarations for each row execute function app.touch_updated_at();

create trigger people_audit after insert or update or delete on public.people for each row execute function audit.record();
create trigger checks_audit after insert or update or delete on public.checks for each row execute function audit.record();
create trigger vacancies_audit after insert or update or delete on public.vacancies for each row execute function audit.record();
create trigger applications_audit after insert or update or delete on public.applications for each row execute function audit.record();
create trigger tasks_audit after update on public.application_tasks for each row execute function audit.record();
create trigger refs_audit after insert or update or delete on public.referee_requests for each row execute function audit.record();
create trigger decl_audit after insert or update or delete on public.safeguarding_declarations for each row execute function audit.record();
create trigger documents_audit after insert or update or delete on public.documents for each row execute function audit.record();

-- New person → one row for every check type.
create or replace function app.create_checks()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.checks (org_id, person_id, type)
  select new.org_id, new.id, t from unnest(enum_range(null::public.check_type)) t;
  return new;
end;
$$;
create trigger people_create_checks after insert on public.people
  for each row execute function app.create_checks();

-- Rules for changing a check.
create or replace function app.guard_check()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.org_id <> old.org_id or new.person_id <> old.person_id or new.type <> old.type then
    raise exception 'A check cannot be moved to another person';
  end if;

  if old.status in ('verified', 'not_required')
     and row(new.status, new.checked_on, new.method, new.reference, new.review_on, new.notes)
         is distinct from row(old.status, old.checked_on, old.method, old.reference, old.review_on, old.notes)
     and not app.is_hr(new.org_id) then
    raise exception 'Only an HR manager or owner can change a verified check' using errcode = '42501';
  end if;

  if new.status in ('verified', 'not_required') then
    if new.status is distinct from old.status
       or row(new.checked_on, new.method, new.reference, new.review_on, new.notes)
          is distinct from row(old.checked_on, old.method, old.reference, old.review_on, old.notes) then
      if not app.is_hr(new.org_id) then
        raise exception 'Only an HR manager or owner can verify checks' using errcode = '42501';
      end if;
      new.verified_by := auth.uid();
      new.verified_at := now();
    end if;
    if new.status = 'verified' and new.checked_on is null then
      raise exception 'Record the date the check was carried out';
    end if;
    if new.status = 'not_required' then
      if app.mandatory_check(new.type) then
        raise exception 'This check is always required for people working with children';
      end if;
      if char_length(coalesce(new.notes, '')) < 10 then
        raise exception 'Explain why this check is not required';
      end if;
    end if;
  else
    new.verified_by := null;
    new.verified_at := null;
  end if;
  return new;
end;
$$;
create trigger checks_guard before update on public.checks
  for each row execute function app.guard_check();

-- If a required check stops being verified after someone was cleared to start,
-- the clearance is withdrawn until HR approves again.
create or replace function app.revoke_clearance_on_check_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.status in ('verified','not_required') and new.status not in ('verified','not_required') then
    update public.applications
       set start_approved_at = null,
           start_approved_by = null,
           approval_revoked_reason = format('%s check changed to "%s" on %s',
             app.check_label(new.type), replace(new.status::text, '_', ' '), to_char(now(), 'DD Mon YYYY'))
     where person_id = new.person_id and start_approved_at is not null;
  end if;
  return new;
end;
$$;
create trigger checks_revoke_clearance after update on public.checks
  for each row execute function app.revoke_clearance_on_check_change();

-- New application → copy the standard task list.
create or replace function app.create_tasks()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.application_tasks
    (org_id, application_id, key, position, title, stage, queue, required_before_start, waivable, decision)
  select new.org_id, new.id, t.key, t.position, t.title, t.stage, t.queue, t.required_before_start, t.waivable, t.decision
  from public.task_templates t;
  return new;
end;
$$;
create trigger applications_create_tasks after insert on public.applications
  for each row execute function app.create_tasks();

-- Start approval can only be set through approve_start().
create or replace function app.guard_application()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.start_approved_at is not null or new.start_approved_by is not null then
      raise exception 'Use approve_start() to clear someone to start';
    end if;
    return new;
  end if;
  if new.org_id <> old.org_id or new.person_id <> old.person_id then
    raise exception 'An application cannot be moved to another person';
  end if;
  if row(new.start_approved_at, new.start_approved_by, new.approval_revoked_reason)
     is distinct from row(old.start_approved_at, old.start_approved_by, old.approval_revoked_reason)
     and current_user in ('authenticated', 'anon') then
    -- Only the database's own functions (approve_start, clearance revocation) run
    -- as the owner role; a signed-in user editing the row directly cannot.
    raise exception 'Use approve_start() to clear someone to start';
  end if;
  return new;
end;
$$;
create trigger applications_guard before insert or update on public.applications
  for each row execute function app.guard_application();

-- Rules for changing a task.
create or replace function app.guard_task()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if row(new.org_id, new.application_id, new.key, new.position, new.title, new.stage, new.queue,
         new.required_before_start, new.waivable, new.decision)
     is distinct from
     row(old.org_id, old.application_id, old.key, old.position, old.title, old.stage, old.queue,
         old.required_before_start, old.waivable, old.decision) then
    raise exception 'The task definition cannot be changed';
  end if;

  if new.status = 'not_applicable' and not new.waivable then
    raise exception 'This task cannot be marked not applicable';
  end if;
  if new.result <> 'pending' and not new.decision then
    raise exception 'Only decision tasks record a pass, hold or decline';
  end if;

  if (new.status, new.result) is distinct from (old.status, old.result)
     and new.queue in ('vetting', 'safeguarding')
     and not app.is_hr(new.org_id) then
    raise exception 'Only an HR manager or owner can complete vetting and safeguarding tasks' using errcode = '42501';
  end if;

  if new.status = 'done' and old.status <> 'done' then
    new.completed_by := auth.uid();
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_by := null;
    new.completed_at := null;
  end if;
  return new;
end;
$$;
create trigger tasks_guard before update on public.application_tasks
  for each row execute function app.guard_task();

-- Rules for references: the response and token are only written by the
-- functions below, and only HR can sign a reference off.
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
create trigger refs_guard before insert or update on public.referee_requests
  for each row execute function app.guard_reference();

create or replace function app.stamp_declaration()
returns trigger language plpgsql set search_path = ''
as $$ begin new.recorded_by := auth.uid(); return new; end; $$;
create trigger decl_stamp before insert or update on public.safeguarding_declarations
  for each row execute function app.stamp_declaration();

create or replace function app.stamp_document()
returns trigger language plpgsql set search_path = ''
as $$ begin new.uploaded_by := auth.uid(); new.uploaded_at := now(); return new; end; $$;
create trigger documents_stamp before insert on public.documents
  for each row execute function app.stamp_document();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.people enable row level security;
alter table public.checks enable row level security;
alter table public.vacancies enable row level security;
alter table public.applications enable row level security;
alter table public.task_templates enable row level security;
alter table public.application_tasks enable row level security;
alter table public.referee_requests enable row level security;
alter table public.safeguarding_declarations enable row level security;
alter table public.documents enable row level security;

create policy people_read on public.people for select to authenticated
  using (app.is_recruiter(org_id) or user_id = auth.uid());
create policy people_insert on public.people for insert to authenticated
  with check (app.is_recruiter(org_id));
create policy people_update on public.people for update to authenticated
  using (app.is_recruiter(org_id)) with check (app.is_recruiter(org_id));
create policy people_delete on public.people for delete to authenticated
  using (app.is_hr(org_id));

create policy checks_read on public.checks for select to authenticated
  using (app.is_recruiter(org_id)
         or exists (select 1 from public.people p where p.id = person_id and p.user_id = auth.uid()));
-- Recruiters may mark checks requested/pending; verification is gated by app.guard_check.
create policy checks_update on public.checks for update to authenticated
  using (app.is_recruiter(org_id)) with check (app.is_recruiter(org_id));

create policy vacancies_all on public.vacancies for all to authenticated
  using (app.is_recruiter(org_id)) with check (app.is_recruiter(org_id));

create policy applications_read on public.applications for select to authenticated
  using (app.is_recruiter(org_id));
create policy applications_insert on public.applications for insert to authenticated
  with check (app.is_recruiter(org_id));
create policy applications_update on public.applications for update to authenticated
  using (app.is_recruiter(org_id)) with check (app.is_recruiter(org_id));
create policy applications_delete on public.applications for delete to authenticated
  using (app.is_hr(org_id));

create policy templates_read on public.task_templates for select to authenticated using (true);

create policy tasks_read on public.application_tasks for select to authenticated
  using (app.is_recruiter(org_id));
create policy tasks_update on public.application_tasks for update to authenticated
  using (app.is_recruiter(org_id)) with check (app.is_recruiter(org_id));

create policy refs_read on public.referee_requests for select to authenticated
  using (app.is_recruiter(org_id));
create policy refs_insert on public.referee_requests for insert to authenticated
  with check (app.is_recruiter(org_id));
create policy refs_update on public.referee_requests for update to authenticated
  using (app.is_recruiter(org_id)) with check (app.is_recruiter(org_id));
create policy refs_delete on public.referee_requests for delete to authenticated
  using (app.is_recruiter(org_id) and status = 'draft');

create policy decl_all on public.safeguarding_declarations for all to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));

create policy documents_read on public.documents for select to authenticated
  using (app.is_hr(org_id) or (app.is_recruiter(org_id) and not app.restricted_document(kind)));
create policy documents_insert on public.documents for insert to authenticated
  with check (app.is_recruiter(org_id));
create policy documents_delete on public.documents for delete to authenticated
  using (app.is_hr(org_id));

-- ---------------------------------------------------------------------------
-- File storage policies (Supabase Storage)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('people-documents', 'people-documents', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/heic'])
on conflict (id) do nothing;

create policy people_docs_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'people-documents'
              and app.is_recruiter(app.try_uuid((storage.foldername(name))[1])));
create policy people_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'people-documents'
         and exists (select 1 from public.documents d
                     where d.storage_path = name
                       and (app.is_hr(d.org_id)
                            or (app.is_recruiter(d.org_id) and not app.restricted_document(d.kind)))));
create policy people_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'people-documents'
         and app.is_hr(app.try_uuid((storage.foldername(name))[1])));

-- ---------------------------------------------------------------------------
-- Start approval
-- ---------------------------------------------------------------------------

-- Everything stopping an application from being cleared to start.
create or replace function public.start_blockers(p_application uuid)
returns text[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_app public.applications;
  v_required smallint;
  v_blockers text[] := '{}';
  v_verified_refs int;
begin
  select * into v_app from public.applications where id = p_application;
  if not found or not app.is_recruiter(v_app.org_id) then
    raise exception 'Application not found' using errcode = '42501';
  end if;
  select required_references into v_required from public.organisations where id = v_app.org_id;

  select v_blockers || coalesce(array_agg('Task: ' || t.title order by t.position), '{}') into v_blockers
  from public.application_tasks t
  where t.application_id = p_application and t.required_before_start
    and t.status not in ('done', 'not_applicable');

  select v_blockers || coalesce(array_agg('Decision not passed: ' || t.title order by t.position), '{}') into v_blockers
  from public.application_tasks t
  where t.application_id = p_application and t.decision and t.status = 'done' and t.result <> 'pass';

  select v_blockers || coalesce(array_agg('Check: ' || app.check_label(c.type) order by c.type), '{}') into v_blockers
  from public.checks c
  where c.person_id = v_app.person_id
    and not (c.status = 'verified' or (c.status = 'not_required' and not app.mandatory_check(c.type)));

  select count(*) into v_verified_refs from public.referee_requests r
  where r.application_id = p_application and r.status = 'verified';
  if v_verified_refs < v_required then
    v_blockers := v_blockers || format('References: %s of %s verified', v_verified_refs, v_required);
  end if;
  if exists (select 1 from public.referee_requests r where r.application_id = p_application and r.status = 'concern') then
    v_blockers := v_blockers || 'A reference has an unresolved concern'::text;
  end if;

  if not exists (select 1 from public.safeguarding_declarations d where d.application_id = p_application) then
    v_blockers := v_blockers || 'Safeguarding declaration not recorded'::text;
  end if;
  if v_app.outcome in ('rejected', 'withdrawn') then
    v_blockers := v_blockers || format('Application is %s', v_app.outcome);
  end if;
  return v_blockers;
end;
$$;

create or replace function public.approve_start(p_application uuid)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_blockers text[];
  v_now timestamptz := now();
begin
  select org_id into v_org from public.applications where id = p_application for update;
  if v_org is null or not app.is_hr(v_org) then
    raise exception 'Only an HR manager or owner can approve a start' using errcode = '42501';
  end if;
  v_blockers := public.start_blockers(p_application);
  if cardinality(v_blockers) > 0 then
    raise exception 'Cannot approve yet: %', array_to_string(v_blockers, '; ');
  end if;
  update public.applications
     set start_approved_at = v_now, start_approved_by = auth.uid(), approval_revoked_reason = null,
         outcome = 'hired'
   where id = p_application;
  update public.people p set status = 'active'
    from public.applications a where a.id = p_application and p.id = a.person_id;
  return v_now;
end;
$$;

-- ---------------------------------------------------------------------------
-- Referee link: issue (staff) and use (referee, no account)
-- ---------------------------------------------------------------------------
create or replace function public.issue_reference_link(p_reference uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_status public.reference_status;
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select org_id, status into v_org, v_status from public.referee_requests where id = p_reference for update;
  if v_org is null or not app.is_recruiter(v_org) then
    raise exception 'Reference not found' using errcode = '42501';
  end if;
  if v_status not in ('draft', 'sent') then
    raise exception 'This reference has already been answered';
  end if;
  update public.referee_requests
     set token_hash = extensions.digest(v_token, 'sha256'),
         token_expires_at = now() + interval '21 days',
         sent_at = now(),
         status = 'sent'
   where id = p_reference;
  return v_token;  -- only ever returned once; the database keeps the hash
end;
$$;

-- What the referee sees: minimal detail, and only with a valid link.
create or replace function public.reference_form(p_token text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'organisation', o.name,
    'candidate', p.first_name || ' ' || p.last_name,
    'role', v.title,
    'referee', r.referee_name)
  from public.referee_requests r
  join public.applications a on a.id = r.application_id
  join public.people p on p.id = a.person_id
  join public.organisations o on o.id = r.org_id
  left join public.vacancies v on v.id = a.vacancy_id
  where p_token ~ '^[0-9a-f]{64}$'
    and r.token_hash = extensions.digest(p_token, 'sha256')
    and r.status = 'sent'
    and r.token_expires_at > now();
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
     set response = p_response, received_at = now(), status = 'received',
         token_hash = null, token_expires_at = null   -- the link works once
   where id = v_id;
  return true;
end;
$$;

revoke all on function public.start_blockers(uuid), public.approve_start(uuid),
  public.issue_reference_link(uuid), public.reference_form(text),
  public.submit_reference(text, jsonb) from public, anon;
grant execute on function public.start_blockers(uuid), public.approve_start(uuid),
  public.issue_reference_link(uuid) to authenticated;
grant execute on function public.reference_form(text), public.submit_reference(text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Single central record view (HR managers and owners)
-- ---------------------------------------------------------------------------
create view public.central_record with (security_invoker = true) as
select
  p.org_id, p.id as person_id, p.first_name, p.last_name, p.status, p.work_area, p.setting, p.start_date,
  max(c.checked_on) filter (where c.type = 'identity')              as identity_checked_on,
  max(c.status::text) filter (where c.type = 'identity')            as identity_status,
  max(c.checked_on) filter (where c.type = 'right_to_work')         as right_to_work_checked_on,
  max(c.status::text) filter (where c.type = 'right_to_work')       as right_to_work_status,
  max(c.checked_on) filter (where c.type = 'dbs')                   as dbs_checked_on,
  max(c.reference) filter (where c.type = 'dbs')                    as dbs_certificate,
  max(c.status::text) filter (where c.type = 'dbs')                 as dbs_status,
  max(c.checked_on) filter (where c.type = 'barred_list')           as barred_list_checked_on,
  max(c.status::text) filter (where c.type = 'barred_list')         as barred_list_status,
  max(c.status::text) filter (where c.type = 'overseas')            as overseas_status,
  max(c.status::text) filter (where c.type = 'qualifications')      as qualifications_status,
  max(c.status::text) filter (where c.type = 'disqualification')    as disqualification_status,
  max(c.checked_on) filter (where c.type = 'safeguarding_training') as safeguarding_training_on,
  max(c.checked_on) filter (where c.type = 'first_aid')             as first_aid_on,
  min(c.review_on) filter (where c.review_on is not null)           as next_review_on
from public.people p
join public.checks c on c.person_id = p.id
where app.is_hr(p.org_id)
group by p.id;

revoke all on public.central_record from public, anon;
grant select on public.central_record to authenticated;
