-- Onside ID: a photo on each person's record, and a lookup for partner schools.
-- * people.photo_path: the person's photo, in the private "staff-photos" bucket (<org_id>/<uuid>.jpg|png).
-- * school_id_lookups: every lookup a school contact makes, matched or not. Written only by
--   school_find_staff(); a matched row lets that contact see that one Onside ID for 15 minutes.
-- * school_find_staff(dbs number, surname): both must match an active person with a verified DBS.
-- * school_staff_id(lookup): the little a school sees: name, DBS number and date, and whether there is a photo.

alter table public.people
  add column photo_path text check (photo_path is null or char_length(photo_path) <= 200);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-photos', 'staff-photos', false, 5242880, array['image/jpeg','image/png'])
on conflict (id) do nothing;

create table public.school_id_lookups (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  site_id     uuid not null,
  user_id     uuid not null references auth.users (id) on delete cascade,
  person_id   uuid,                      -- null when nothing matched
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '15 minutes',
  foreign key (org_id, site_id) references public.sites (org_id, id) on delete cascade,
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create index school_id_lookups_user_idx on public.school_id_lookups (user_id, created_at desc);
create index school_id_lookups_org_idx on public.school_id_lookups (org_id, created_at desc);

create trigger school_id_lookups_audit after insert or update or delete on public.school_id_lookups
  for each row execute function audit.record();

alter table public.school_id_lookups enable row level security;
-- HR can see who looked up whom. Nobody writes to the table directly.
create policy school_id_lookups_read on public.school_id_lookups for select to authenticated
  using (app.is_hr(org_id));
revoke insert, update, delete on public.school_id_lookups from authenticated, anon;

-- A school contact looks someone up. Returns the lookup id when the DBS number and surname both
-- match an active person with a verified DBS in a club the contact works with; otherwise null.
create or replace function public.school_find_staff(p_dbs text, p_surname text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_dbs     text := regexp_replace(coalesce(p_dbs, ''), '\D', '', 'g');
  v_surname text := lower(btrim(coalesce(p_surname, '')));
  v_org     uuid;
  v_site    uuid;
  v_person  uuid;
  v_id      uuid;
begin
  if v_user is null then
    raise exception 'Sign in first';
  end if;
  select c.org_id, c.site_id into v_org, v_site
  from public.school_contacts c where c.user_id = v_user order by c.created_at limit 1;
  if v_org is null then
    raise exception 'Only school contacts can look up staff';
  end if;
  if (select count(*) from public.school_id_lookups l
      where l.user_id = v_user and l.person_id is null and l.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many attempts. Try again in an hour';
  end if;

  if v_dbs ~ '^[0-9]{12}$' and char_length(v_surname) between 1 and 80 then
    select p.id, p.org_id, sc.site_id into v_person, v_org, v_site
    from public.people p
    join public.checks c on c.person_id = p.id and c.type = 'dbs' and c.status = 'verified'
    join public.school_contacts sc on sc.org_id = p.org_id and sc.user_id = v_user
    where p.status = 'active'
      and regexp_replace(coalesce(c.reference, ''), '\D', '', 'g') = v_dbs
      and lower(btrim(p.last_name)) = v_surname
    order by sc.created_at
    limit 1;
    if v_person is null then
      -- keep the contact's own club and site for the failed attempt
      select c.org_id, c.site_id into v_org, v_site
      from public.school_contacts c where c.user_id = v_user order by c.created_at limit 1;
    end if;
  end if;

  insert into public.school_id_lookups (org_id, site_id, user_id, person_id)
  values (v_org, v_site, v_user, v_person)
  returning id into v_id;
  return case when v_person is null then null else v_id end;
end;
$$;

-- What the school sees for a lookup they made in the last 15 minutes.
create or replace function public.school_staff_id(p_lookup uuid)
returns table (first_name text, last_name text, club text, dbs_number text, dbs_checked_on date,
               has_photo boolean, expires_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.first_name, p.last_name, o.name, regexp_replace(c.reference, '\D', '', 'g'), c.checked_on,
         p.photo_path is not null, l.expires_at
  from public.school_id_lookups l
  join public.people p on p.id = l.person_id and p.status = 'active'
  join public.checks c on c.person_id = p.id and c.type = 'dbs' and c.status = 'verified'
  join public.organisations o on o.id = p.org_id
  where l.id = p_lookup and l.user_id = auth.uid() and l.expires_at > now();
$$;

-- The storage path of the photo for a lookup the caller may still view (null otherwise).
create or replace function public.school_staff_photo(p_lookup uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select p.photo_path
  from public.school_id_lookups l
  join public.people p on p.id = l.person_id and p.status = 'active'
  where l.id = p_lookup and l.user_id = auth.uid() and l.expires_at > now();
$$;

-- True when the caller has a current lookup for the person whose photo this is.
create or replace function app.can_view_staff_photo(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.school_id_lookups l
    join public.people p on p.id = l.person_id
    where l.user_id = auth.uid() and l.expires_at > now() and p.status = 'active'
      and p.photo_path = p_name and p_name like p.org_id::text || '/%');
$$;

revoke all on function public.school_find_staff(text, text), public.school_staff_id(uuid),
  public.school_staff_photo(uuid), app.can_view_staff_photo(text) from public, anon;
grant execute on function public.school_find_staff(text, text), public.school_staff_id(uuid),
  public.school_staff_photo(uuid), app.can_view_staff_photo(text) to authenticated;

-- Photos: HR upload and remove; the club's recruiters and HR can see them; a school contact
-- can see one only while they have a current lookup for that person.
create policy staff_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-photos' and app.is_hr(app.try_uuid((storage.foldername(name))[1])));
create policy staff_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'staff-photos'
         and (app.is_recruiter(app.try_uuid((storage.foldername(name))[1])) or app.can_view_staff_photo(name)));
create policy staff_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'staff-photos' and app.is_hr(app.try_uuid((storage.foldername(name))[1])));

-- Only HR change a person's photo, and it must sit in the club's own folder.
create or replace function app.guard_person_photo()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.photo_path is distinct from old.photo_path and current_user in ('authenticated', 'anon') then
    if not app.is_hr(new.org_id) then
      raise exception 'Only HR can change a photo';
    end if;
    if new.photo_path is not null and new.photo_path not like new.org_id::text || '/%' then
      raise exception 'Photo is not in this club''s folder';
    end if;
  end if;
  return new;
end;
$$;
create trigger people_photo_guard before update of photo_path on public.people
  for each row execute function app.guard_person_photo();
