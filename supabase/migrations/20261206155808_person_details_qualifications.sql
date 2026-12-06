-- Personal details and qualifications for each person.
--
-- * person_details: date of birth, home address, emergency contact, contract type and
--   working pattern. HR managers and owners only — recruiters and staff can't read them.
-- * qualifications: courses and certificates (first aid, safeguarding, coaching awards…)
--   with completion and expiry dates. Readable by anyone who can see the person's record;
--   changed by recruiters, HR and owners.

create table public.person_details (
  person_id          uuid primary key,
  org_id             uuid not null,
  date_of_birth      date check (date_of_birth is null or date_of_birth >= '1900-01-01'),
  home_address       text check (home_address is null or char_length(home_address) <= 300),
  emergency_contact  text check (emergency_contact is null or char_length(emergency_contact) <= 200),
  contract_type      text check (contract_type is null or char_length(contract_type) <= 80),
  working_pattern    text check (working_pattern is null or char_length(working_pattern) <= 80),
  updated_at         timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);

create table public.qualifications (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  person_id     uuid not null,
  category      text check (category is null or char_length(category) <= 60),
  title         text not null check (char_length(title) between 1 and 200),
  level         text check (level is null or char_length(level) <= 60),
  provider      text check (provider is null or char_length(provider) <= 120),
  completed_on  date,
  expires_on    date,
  no_expiry     boolean not null default false,
  reference     text check (reference is null or char_length(reference) <= 120),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade,
  check (not (no_expiry and expires_on is not null)),
  check (expires_on is null or completed_on is null or expires_on >= completed_on)
);
create index qualifications_person_idx on public.qualifications (person_id, expires_on);

create trigger person_details_touch before update on public.person_details
  for each row execute function app.touch_updated_at();
create trigger qualifications_touch before update on public.qualifications
  for each row execute function app.touch_updated_at();
create trigger person_details_audit after insert or update or delete on public.person_details
  for each row execute function audit.record();
create trigger qualifications_audit after insert or update or delete on public.qualifications
  for each row execute function audit.record();

alter table public.person_details enable row level security;
alter table public.qualifications enable row level security;

create policy person_details_hr on public.person_details for all to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));

create policy qualifications_read on public.qualifications for select to authenticated
  using (app.is_recruiter(org_id)
         or exists (select 1 from public.people p where p.id = person_id and p.user_id = auth.uid()));
create policy qualifications_insert on public.qualifications for insert to authenticated
  with check (app.is_recruiter(org_id));
create policy qualifications_update on public.qualifications for update to authenticated
  using (app.is_recruiter(org_id)) with check (app.is_recruiter(org_id));
create policy qualifications_delete on public.qualifications for delete to authenticated
  using (app.is_recruiter(org_id));
