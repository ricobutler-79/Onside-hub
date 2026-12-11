-- Staff observations: ongoing practical observations of people who work for the club, shared with
-- them as a two-way exercise. (The pre-employment scorecard, practical_observations, is separate
-- and stays HR only.)
--
--   1. HR plans an observation. The member of staff is asked for a short self-assessment first:
--      up to three strengths, the one thing they most want to get better at, and anything they would
--      like the observer to look out for.
--   2. The observer (an HR manager or the owner) scores each standard 1 to 4 or "not seen", ticks what
--      they saw and adds notes. Nothing has to be scored. While it is "planned" the member of staff
--      cannot see any of it.
--   3. Sharing it shows it to the member of staff and locks the observer's side. They reply with what
--      they thought went well and what they would like help with, and tick that they have read it and
--      talked it through.
--
--   staff_observations             one row per observation. HR and the owner read it and write the
--                                  observer's columns while it is planned. Nobody else reads the table.
--   share_staff_observation()      HR: share it (needs the date it happened).
--   my_observations()              the signed-in member of staff's own observations; the observer's
--                                  side is blank until it is shared.
--   save_my_self_assessment()      staff: before it is shared.
--   save_my_observation_reply()    staff: once it is shared.

create table public.staff_observations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations (id) on delete cascade,
  person_id       uuid not null,
  context         text not null check (context in ('schools', 'wraparound')),
  status          text not null default 'planned' check (status in ('planned', 'shared')),
  planned_for     date,
  -- The observer's side
  observed_on     date,
  setting         text check (setting is null or char_length(setting) <= 120),
  year_group      text check (year_group is null or char_length(year_group) <= 40),
  activity        text check (activity is null or char_length(activity) <= 40),
  observer        text check (observer is null or char_length(observer) <= 120),
  -- { "<standard key>": { "score": 1 | 2 | 3 | 4 | "ns", "seen": ["..."], "note": "..." } }
  ratings         jsonb not null default '{}'::jsonb check (jsonb_typeof(ratings) = 'object' and pg_column_size(ratings) <= 30000),
  overall         text check (overall in ('strong', 'on_track', 'support')),
  went_well       text check (went_well is null or char_length(went_well) <= 4000),
  next_steps      text check (next_steps is null or char_length(next_steps) <= 4000),
  -- The member of staff's side: written only by the functions below
  self_strengths  text[] not null default '{}' check (cardinality(self_strengths) <= 3),
  self_improve    text check (self_improve is null or char_length(self_improve) <= 30),
  self_note       text check (self_note is null or char_length(self_note) <= 1000),
  self_at         timestamptz,
  reply_well      text check (reply_well is null or char_length(reply_well) <= 2000),
  reply_help      text check (reply_help is null or char_length(reply_help) <= 2000),
  read_at         timestamptz,
  discussed_at    timestamptz,
  replied_at      timestamptz,
  shared_at       timestamptz,
  shared_by       uuid references auth.users (id),
  recorded_by     uuid default auth.uid() references auth.users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create index staff_observations_person_idx on public.staff_observations (org_id, person_id);

create trigger staff_observations_touch before update on public.staff_observations
  for each row execute function app.touch_updated_at();
create trigger staff_observations_audit after insert or update or delete on public.staff_observations
  for each row execute function audit.record();

alter table public.staff_observations enable row level security;
-- HR managers and the owner only. The observer's side can change only while it is planned; once it
-- is shared it is the record both sides have seen. A planned one can be removed; a shared one cannot.
create policy staff_obs_read on public.staff_observations for select to authenticated
  using (org_id = any ((select app.hr_orgs())::uuid[]));
create policy staff_obs_add on public.staff_observations for insert to authenticated
  with check (org_id = any ((select app.hr_orgs())::uuid[]) and status = 'planned');
create policy staff_obs_change on public.staff_observations for update to authenticated
  using (org_id = any ((select app.hr_orgs())::uuid[]) and status = 'planned')
  with check (org_id = any ((select app.hr_orgs())::uuid[]) and status = 'planned');
create policy staff_obs_remove on public.staff_observations for delete to authenticated
  using (org_id = any ((select app.hr_orgs())::uuid[]) and status = 'planned');

-- Column grants: HR never writes the member of staff's answers, the status or who shared it.
revoke all on public.staff_observations from anon, authenticated;
grant select, delete on public.staff_observations to authenticated;
grant insert (org_id, person_id, context, planned_for) on public.staff_observations to authenticated;
grant update (planned_for, observed_on, setting, year_group, activity, observer, ratings, overall, went_well, next_steps)
  on public.staff_observations to authenticated;

-- ---------------------------------------------------------------------------
-- HR: share it with the member of staff
-- ---------------------------------------------------------------------------
create or replace function public.share_staff_observation(p_observation uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_status text;
  v_date date;
begin
  select o.org_id, o.status, o.observed_on into v_org, v_status, v_date
    from public.staff_observations o where o.id = p_observation;
  if v_org is null or not app.is_hr(v_org) then
    raise exception 'Only an HR manager or owner can share an observation' using errcode = '42501';
  end if;
  if v_status = 'shared' then
    raise exception 'This observation has already been shared';
  end if;
  if v_date is null then
    raise exception 'Add the date of the observation before sharing it';
  end if;
  if v_date > current_date then
    raise exception 'The date of the observation can’t be in the future';
  end if;
  update public.staff_observations
     set status = 'shared', shared_at = now(), shared_by = auth.uid()
   where id = p_observation;
end;
$$;
revoke all on function public.share_staff_observation(uuid) from public, anon;
grant execute on function public.share_staff_observation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The signed-in member of staff's own observations
-- ---------------------------------------------------------------------------
create or replace function public.my_observations()
returns table (
  id uuid, club text, first_name text, last_name text, context text, status text, planned_for date,
  self_strengths text[], self_improve text, self_note text, self_at timestamptz,
  observed_on date, setting text, year_group text, activity text, observer text, ratings jsonb,
  overall text, went_well text, next_steps text, shared_at timestamptz,
  reply_well text, reply_help text, read_at timestamptz, discussed_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select o.id, org.name, p.first_name, p.last_name, o.context, o.status, o.planned_for,
         o.self_strengths, o.self_improve, o.self_note, o.self_at,
         -- The observer's side stays blank until it has been shared.
         case when o.status = 'shared' then o.observed_on end,
         case when o.status = 'shared' then o.setting end,
         case when o.status = 'shared' then o.year_group end,
         case when o.status = 'shared' then o.activity end,
         case when o.status = 'shared' then o.observer end,
         case when o.status = 'shared' then o.ratings end,
         case when o.status = 'shared' then o.overall end,
         case when o.status = 'shared' then o.went_well end,
         case when o.status = 'shared' then o.next_steps end,
         o.shared_at, o.reply_well, o.reply_help, o.read_at, o.discussed_at
  from public.staff_observations o
  join public.people p on p.id = o.person_id
  join public.organisations org on org.id = o.org_id
  where p.user_id = auth.uid() and p.status = 'active'
  order by coalesce(o.observed_on, o.planned_for, o.created_at::date) desc, o.created_at desc;
$$;
revoke all on function public.my_observations() from public, anon;
grant execute on function public.my_observations() to authenticated;

create or replace function public.save_my_self_assessment(
  p_observation uuid, p_strengths text[], p_improve text, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_strengths text[] := coalesce(p_strengths, '{}');
  v_improve text := nullif(btrim(p_improve), '');
  v_note text := nullif(btrim(p_note), '');
begin
  select o.status into v_status
    from public.staff_observations o
    join public.people p on p.id = o.person_id
   where o.id = p_observation and p.user_id = auth.uid() and p.status = 'active';
  if v_status is null then
    raise exception 'You can only fill in your own self-assessment' using errcode = '42501';
  end if;
  if v_status <> 'planned' then
    raise exception 'This observation has been shared, so the self-assessment is closed';
  end if;
  if cardinality(v_strengths) > 3 then
    raise exception 'Choose up to three strengths';
  end if;
  if exists (select 1 from unnest(v_strengths || array[coalesce(v_improve, 'ok')]) k where k !~ '^[a-z_]{1,30}$') then
    raise exception 'Some of those choices aren’t valid. Please try again';
  end if;
  if char_length(coalesce(v_note, '')) > 1000 then
    raise exception 'Your note is too long. Please shorten it and try again';
  end if;
  update public.staff_observations
     set self_strengths = v_strengths, self_improve = v_improve, self_note = v_note, self_at = now()
   where id = p_observation;
end;
$$;
revoke all on function public.save_my_self_assessment(uuid, text[], text, text) from public, anon;
grant execute on function public.save_my_self_assessment(uuid, text[], text, text) to authenticated;

create or replace function public.save_my_observation_reply(
  p_observation uuid, p_well text, p_help text, p_read boolean, p_discussed boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_well text := nullif(btrim(p_well), '');
  v_help text := nullif(btrim(p_help), '');
begin
  select o.status into v_status
    from public.staff_observations o
    join public.people p on p.id = o.person_id
   where o.id = p_observation and p.user_id = auth.uid() and p.status = 'active';
  if v_status is null then
    raise exception 'You can only reply to your own observation' using errcode = '42501';
  end if;
  if v_status <> 'shared' then
    raise exception 'This observation hasn’t been shared with you yet';
  end if;
  if char_length(coalesce(v_well, '')) > 2000 or char_length(coalesce(v_help, '')) > 2000 then
    raise exception 'One of your answers is too long. Please shorten it and try again';
  end if;
  -- Once ticked, "read" and "talked it through" keep the day they were first ticked.
  update public.staff_observations
     set reply_well = v_well, reply_help = v_help, replied_at = now(),
         read_at = case when coalesce(p_read, false) then coalesce(read_at, now()) else read_at end,
         discussed_at = case when coalesce(p_discussed, false) then coalesce(discussed_at, now()) else discussed_at end
   where id = p_observation;
end;
$$;
revoke all on function public.save_my_observation_reply(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.save_my_observation_reply(uuid, text, text, boolean, boolean) to authenticated;
