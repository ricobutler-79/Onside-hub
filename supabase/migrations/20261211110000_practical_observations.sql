-- Practical observation scorecard: HR's notes from watching a candidate deliver a session (a PE
-- lesson in school, or a wraparound session), each standard rated green, amber or red, with an
-- overall view on suitability. HR managers and the owner only: recruiters and the candidate can't
-- see it.
create table public.practical_observations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations (id) on delete cascade,
  application_id  uuid not null,
  context         text not null check (context in ('schools', 'wraparound')),
  observed_on     date not null,
  setting         text check (setting is null or char_length(setting) <= 120),
  observer        text check (observer is null or char_length(observer) <= 120),
  -- { "<standard key>": { "rag": "green" | "amber" | "red", "note": "..." } }
  ratings         jsonb not null default '{}'::jsonb check (jsonb_typeof(ratings) = 'object' and pg_column_size(ratings) <= 20000),
  overall         text check (overall in ('suitable', 'support', 'not_suitable')),
  notes           text check (notes is null or char_length(notes) <= 4000),
  recorded_by     uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (org_id, application_id) references public.applications (org_id, id) on delete cascade
);
create index practical_observations_app_idx on public.practical_observations (org_id, application_id);

alter table public.practical_observations enable row level security;
create policy obs_hr on public.practical_observations for all to authenticated
  using (org_id = any ((select app.hr_orgs())::uuid[]))
  with check (org_id = any ((select app.hr_orgs())::uuid[]));
revoke all on public.practical_observations from anon;

create trigger obs_audit after insert or update or delete on public.practical_observations
  for each row execute function audit.record();
