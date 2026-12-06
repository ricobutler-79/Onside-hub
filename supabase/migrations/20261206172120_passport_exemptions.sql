-- Passport: training items HR has marked "not required" for one person, with a reason.
-- Only the four training items can be waived; ID, right to work and DBS never can.
create table public.passport_exemptions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  person_id   uuid not null,
  item        text not null check (item in ('safeguarding', 'first_aid', 'allergy', 'food_hygiene')),
  reason      text not null check (char_length(reason) between 5 and 300),
  created_by  uuid references auth.users (id),
  created_at  timestamptz not null default now(),
  unique (person_id, item),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);

create trigger passport_exemptions_stamp before insert on public.passport_exemptions
  for each row execute function app.stamp_rate();
create trigger passport_exemptions_audit after insert or update or delete on public.passport_exemptions
  for each row execute function audit.record();

alter table public.passport_exemptions enable row level security;
create policy passport_exemptions_read on public.passport_exemptions for select to authenticated
  using (app.is_recruiter(org_id));
create policy passport_exemptions_insert on public.passport_exemptions for insert to authenticated
  with check (app.is_hr(org_id));
create policy passport_exemptions_delete on public.passport_exemptions for delete to authenticated
  using (app.is_hr(org_id));
