-- A second, private copy of uploaded files (database backups don't include Storage).
-- No policies at all: only the server role, used by the weekly copy job, can read or write it.
-- Nobody signed in to the hub, the portal or the school check can see it.
insert into storage.buckets (id, name, public, file_size_limit)
values ('files-backup', 'files-backup', false, 10485760)
on conflict (id) do nothing;
