-- Training set-up requests. When HR accepts an application form, the hub emails the person who
-- sets new starters up on the training portal (SSCPD) with the candidate's name and email, so
-- they can be enrolled on KCSIE and Allergies and Anaphylaxis. Each email sent is recorded here,
-- so the application shows when it was asked for and HR can send it again.

-- Who to email, per club. Set by the owner (org_update policy); readable by the club's members.
alter table public.organisations
  add column training_contact_name  text check (training_contact_name is null or char_length(training_contact_name) between 1 and 120),
  add column training_contact_email text check (training_contact_email is null
    or (char_length(training_contact_email) <= 254 and training_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));

create table public.training_requests (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  application_id  uuid not null,
  sent_to         text not null check (char_length(sent_to) <= 254),
  sent_by         uuid references auth.users (id) default auth.uid(),
  sent_at         timestamptz not null default now(),
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete cascade
);
create index training_requests_idx on public.training_requests (org_id, application_id, sent_at desc);

alter table public.training_requests enable row level security;
create policy training_requests_read on public.training_requests for select to authenticated
  using (app.is_recruiter(org_id));
create policy training_requests_insert on public.training_requests for insert to authenticated
  with check (app.is_recruiter(org_id) and sent_by = auth.uid());
create trigger training_requests_audit after insert or update or delete on public.training_requests
  for each row execute function audit.record();
grant select, insert on public.training_requests to authenticated;
