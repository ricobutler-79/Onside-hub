-- Onside Hub v2 — applicant portal
--
-- Applicants sign in with an emailed link (no password, no club membership).
-- Their login is linked to their person record (people.user_id), and every rule
-- below lets them see and change only their own application.
--
--   applicant : read own person row, check statuses, application and form;
--               edit the form while it is a draft or changes were requested;
--               submit it; record their safeguarding declaration once shortlisted
--   recruiter : invite, read, accept or send back the form — never edit the answers
--   HR        : as recruiter, plus read declarations

create type public.form_status as enum ('draft', 'submitted', 'changes_requested', 'accepted');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Is this person record the signed-in user's own?
create or replace function app.is_self(p_person uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.people p where p.id = p_person and p.user_id = auth.uid());
$$;

-- May the signed-in applicant record their safeguarding declaration?
-- Only after a passed shortlisting decision, and until HR has completed the
-- declaration review.
create or replace function app.applicant_can_declare(p_application uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.applications a
    join public.people p on p.id = a.person_id and p.user_id = auth.uid()
    where a.id = p_application
      and a.outcome in ('active', 'on_hold')
      and exists (select 1 from public.application_tasks t
                  where t.application_id = a.id and t.key = 'shortlist_decision'
                    and t.status = 'done' and t.result = 'pass')
      and not exists (select 1 from public.application_tasks t
                      where t.application_id = a.id and t.key = 'safeguarding_declaration'
                        and t.status = 'done'));
$$;

grant execute on function app.is_self(uuid), app.applicant_can_declare(uuid) to authenticated;

-- For the portal page: may I complete my declaration yet? (Only answers about
-- the caller's own application; false for anything else.)
create or replace function public.can_declare(p_application uuid)
returns boolean language sql stable set search_path = ''
as $$ select app.applicant_can_declare(p_application); $$;
revoke all on function public.can_declare(uuid) from public, anon;
grant execute on function public.can_declare(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Logins can only be linked to person records by the server
-- ---------------------------------------------------------------------------
create or replace function app.guard_person_login()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.user_id is distinct from (case when tg_op = 'UPDATE' then old.user_id end) then
    raise exception 'Sign-in links are managed by Onside Hub';
  end if;
  return new;
end;
$$;
create trigger people_guard_login before insert or update on public.people
  for each row execute function app.guard_person_login();

-- Server-only: find an account by email.
create or replace function public.user_id_for_email(p_email text)
returns uuid language sql stable security definer set search_path = ''
as $$ select id from auth.users where lower(email) = lower(trim(p_email)) limit 1; $$;

-- Server-only: is this email a team member of any club? Team members sign in
-- with password + authenticator, never by emailed link.
create or replace function public.is_team_email(p_email text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from auth.users u join public.memberships m on m.user_id = u.id
                 where lower(u.email) = lower(trim(p_email)));
$$;

-- Server-only: link a login to a person record (never re-points an existing link).
create or replace function public.link_person_login(p_person uuid, p_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.people set user_id = p_user
   where id = p_person and (user_id is null or user_id = p_user);
  if not found then raise exception 'This person is already linked to a different sign-in'; end if;
end;
$$;

revoke all on function public.user_id_for_email(text), public.is_team_email(text), public.link_person_login(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.user_id_for_email(text), public.is_team_email(text), public.link_person_login(uuid, uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- Application forms
-- ---------------------------------------------------------------------------
create table public.application_forms (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  application_id  uuid not null unique,
  person_id       uuid not null,
  role_title      text not null check (char_length(role_title) between 1 and 120),
  club_name       text not null check (char_length(club_name) between 1 and 120),
  status          public.form_status not null default 'draft',
  data            jsonb not null default '{}'
                  check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 200000),
  submitted_at    timestamptz,
  review_note     text check (char_length(review_note) <= 2000),
  reviewed_by     uuid references auth.users (id),
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete cascade,
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);

create trigger forms_touch before update on public.application_forms
  for each row execute function app.touch_updated_at();
create trigger forms_audit after insert or update or delete on public.application_forms
  for each row execute function audit.record();

create or replace function app.guard_form()
returns trigger language plpgsql set search_path = ''
as $$
declare v_staff boolean := app.is_recruiter(new.org_id);
begin
  if tg_op = 'INSERT' then
    -- The person always comes from the application, never from the caller.
    select a.person_id into new.person_id from public.applications a
     where a.id = new.application_id and a.org_id = new.org_id;
    if new.status <> 'draft' or new.data <> '{}'::jsonb or new.submitted_at is not null then
      raise exception 'A new application form starts empty';
    end if;
    return new;
  end if;

  if row(new.org_id, new.application_id, new.person_id, new.created_at, new.role_title, new.club_name)
     is distinct from row(old.org_id, old.application_id, old.person_id, old.created_at, old.role_title, old.club_name) then
    raise exception 'These details cannot be changed';
  end if;

  if v_staff then
    -- Staff review the applicant's statement; they never edit it.
    if new.data is distinct from old.data then
      raise exception 'Only the applicant can change their answers';
    end if;
    if new.status is distinct from old.status then
      if old.status <> 'submitted' or new.status not in ('changes_requested', 'accepted') then
        raise exception 'Only a submitted form can be accepted or sent back';
      end if;
      if new.status = 'changes_requested' and char_length(coalesce(new.review_note, '')) < 5 then
        raise exception 'Tell the applicant what to change';
      end if;
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
    return new;
  end if;

  -- The applicant.
  if row(new.review_note, new.reviewed_by, new.reviewed_at)
     is distinct from row(old.review_note, old.reviewed_by, old.reviewed_at) then
    raise exception 'Only the club can review a form';
  end if;
  if old.status not in ('draft', 'changes_requested') then
    raise exception 'This form has been submitted and can no longer be changed';
  end if;
  if new.status is distinct from old.status then
    if new.status <> 'submitted' then raise exception 'You can only submit your form'; end if;
    new.submitted_at := now();
  end if;
  return new;
end;
$$;
create trigger forms_guard before insert or update on public.application_forms
  for each row execute function app.guard_form();

alter table public.application_forms enable row level security;
create policy forms_read on public.application_forms for select to authenticated
  using (app.is_recruiter(org_id) or app.is_self(person_id));
create policy forms_insert on public.application_forms for insert to authenticated
  with check (app.is_recruiter(org_id));
create policy forms_update on public.application_forms for update to authenticated
  using (app.is_recruiter(org_id) or app.is_self(person_id))
  with check (app.is_recruiter(org_id) or app.is_self(person_id));

-- Applicants can see their own application's stage and outcome (not its tasks).
drop policy applications_read on public.applications;
create policy applications_read on public.applications for select to authenticated
  using (app.is_recruiter(org_id) or app.is_self(person_id));

-- ---------------------------------------------------------------------------
-- Safeguarding declaration by the applicant
-- ---------------------------------------------------------------------------
create policy decl_self_read on public.safeguarding_declarations for select to authenticated
  using (exists (select 1 from public.applications a where a.id = application_id and app.is_self(a.person_id)));
create policy decl_self_insert on public.safeguarding_declarations for insert to authenticated
  with check (app.applicant_can_declare(application_id));
create policy decl_self_update on public.safeguarding_declarations for update to authenticated
  using (app.applicant_can_declare(application_id))
  with check (app.applicant_can_declare(application_id));

-- Applicants say whether there is anything to discuss; the details are taken
-- privately by HR, never typed into the portal.
create or replace function app.guard_declaration()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if not app.is_hr(new.org_id) and new.details is not null then
    raise exception 'Please don''t enter details here. HR will contact you privately.';
  end if;
  return new;
end;
$$;
create trigger decl_guard before insert or update on public.safeguarding_declarations
  for each row execute function app.guard_declaration();
