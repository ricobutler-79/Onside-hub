-- Job title for each person (e.g. "Wraparound Activity Leader"), shown on their record.
alter table public.people
  add column job_title text check (job_title is null or char_length(job_title) <= 120);
