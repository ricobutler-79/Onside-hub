-- Single central record reports: every time HR produce the record for someone
-- (Ofsted, a school, the local authority or LADO, an internal audit), it is logged:
-- who, when, for whom, which setting and how many people. Data protection
-- (accountability) and a trail to show what was shared. Written only by
-- log_central_record_export(); HR can read it; nobody can change it.

create table public.central_record_exports (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organisations (id) on delete cascade,
  purpose       text not null check (purpose in ('ofsted', 'school', 'local_authority', 'internal', 'other')),
  setting       text check (setting is null or char_length(setting) <= 120),
  format        text not null check (format in ('report', 'csv')),
  people_count  integer not null check (people_count >= 0),
  exported_by   uuid not null references auth.users (id),
  exported_at   timestamptz not null default now()
);
create index central_record_exports_org_idx on public.central_record_exports (org_id, exported_at desc);

alter table public.central_record_exports enable row level security;
create policy central_record_exports_hr_read on public.central_record_exports for select to authenticated
  using (app.is_hr(org_id));
revoke insert, update, delete on public.central_record_exports from authenticated, anon;

create trigger central_record_exports_audit after insert or update or delete on public.central_record_exports
  for each row execute function audit.record();

create or replace function public.log_central_record_export(
  p_org uuid, p_purpose text, p_setting text, p_format text, p_count integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not app.is_hr(p_org) then
    raise exception 'Only an HR manager or owner can share the central record' using errcode = '42501';
  end if;
  insert into public.central_record_exports (org_id, purpose, setting, format, people_count, exported_by)
  values (p_org, p_purpose, nullif(trim(p_setting), ''), p_format, greatest(coalesce(p_count, 0), 0), auth.uid());
end;
$$;
revoke all on function public.log_central_record_export(uuid, text, text, text, integer) from public, anon;
grant execute on function public.log_central_record_export(uuid, text, text, text, integer) to authenticated;
