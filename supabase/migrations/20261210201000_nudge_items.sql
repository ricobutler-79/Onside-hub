-- Record what a "missing items" email asked for, so HR can see what was requested and when.
-- Item texts only (e.g. "Add 2 referees"); never anything the candidate sent.
alter table public.applicant_nudges
  add column items text[] check (items is null or cardinality(items) <= 12);
