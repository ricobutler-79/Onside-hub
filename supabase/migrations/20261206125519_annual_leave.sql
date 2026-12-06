-- Onside Hub v2 — annual leave
--
-- Rules carried over from v1:
-- * Each club has leave years (e.g. 1 Sep – 31 Aug) with a full-time allowance
--   (e.g. 28 days for a 5-day week). Part-time staff get it pro rata by working days.
-- * A leave day is a working day for that person that isn't a bank holiday or a
--   club closure. Closure days marked "charged" come out of the allowance up front.
-- * Term-time staff are expected to take leave in school holidays; other dates are
--   flagged for exceptional approval (a flag, not a ban).
-- * Staff request leave in the Onside portal; HR managers and owners approve it.
--   Approval is refused by the database if it would overspend the balance.

-- ---------------------------------------------------------------------------
-- Who counts as staff of a club (for reading club calendars)
-- ---------------------------------------------------------------------------
create or replace function app.is_staff_of(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.people p where p.org_id = p_org and p.user_id = auth.uid()); $$;
grant execute on function app.is_staff_of(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Club calendar
-- ---------------------------------------------------------------------------
create table public.leave_years (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organisations (id) on delete cascade,
  starts_on       date not null,
  ends_on         date not null generated always as ((starts_on + interval '1 year' - interval '1 day')::date) stored,
  full_time_days  numeric(5, 2) not null default 28 check (full_time_days between 0 and 60),
  full_time_week  smallint not null default 5 check (full_time_week between 1 and 7),
  created_at      timestamptz not null default now(),
  unique (org_id, starts_on),
  unique (org_id, id)
);

create or replace function app.guard_leave_year()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from public.leave_years y
             where y.org_id = new.org_id and y.id <> new.id
               and y.starts_on <= (new.starts_on + interval '1 year' - interval '1 day')::date
               and y.ends_on >= new.starts_on) then
    raise exception 'That leave year overlaps another one';
  end if;
  return new;
end;
$$;
create trigger leave_years_guard before insert or update on public.leave_years
  for each row execute function app.guard_leave_year();

create table public.leave_closures (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  leave_year_id  uuid not null,
  starts_on      date not null,
  ends_on        date not null,
  label          text not null check (char_length(label) between 1 and 80),
  charged        boolean not null default true,  -- deducted from everyone's allowance
  check (ends_on >= starts_on),
  foreign key (org_id, leave_year_id) references public.leave_years (org_id, id) on delete cascade
);

create table public.school_holidays (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  leave_year_id  uuid not null,
  starts_on      date not null,
  ends_on        date not null,
  label          text not null check (char_length(label) between 1 and 80),
  check (ends_on >= starts_on),
  foreign key (org_id, leave_year_id) references public.leave_years (org_id, id) on delete cascade
);

create table public.bank_holidays (
  org_id  uuid not null references public.organisations (id) on delete cascade,
  day     date not null,
  label   text not null check (char_length(label) between 1 and 80),
  primary key (org_id, day)
);

-- ---------------------------------------------------------------------------
-- Each person's allowance for a leave year
-- ---------------------------------------------------------------------------
create table public.staff_leave_years (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  person_id       uuid not null,
  leave_year_id   uuid not null,
  working_days    smallint[] not null
                  check (cardinality(working_days) between 1 and 7 and working_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  allowance_days  numeric(6, 2) check (allowance_days between 0 and 60),
  carried_over    numeric(6, 2) not null default 0 check (carried_over between -30 and 30),
  term_time_only  boolean not null default false,
  created_at      timestamptz not null default now(),
  unique (person_id, leave_year_id),
  unique (org_id, id),
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade,
  foreign key (org_id, leave_year_id) references public.leave_years (org_id, id) on delete cascade
);

-- Pro rata allowance when HR doesn't set one: full-time days × working days ÷ full-time week.
create or replace function app.default_allowance()
returns trigger language plpgsql set search_path = ''
as $$
declare y public.leave_years;
begin
  if new.allowance_days is null then
    select * into y from public.leave_years where id = new.leave_year_id;
    new.allowance_days := round(y.full_time_days * least(cardinality(new.working_days), y.full_time_week) / y.full_time_week, 2);
  end if;
  return new;
end;
$$;
create trigger staff_leave_years_default before insert or update on public.staff_leave_years
  for each row execute function app.default_allowance();

-- ---------------------------------------------------------------------------
-- Day counting
-- ---------------------------------------------------------------------------

-- Leave days a person would use between two dates (their working days, minus bank
-- holidays and club closures).
create or replace function app.leave_days(p_staff_year uuid, p_from date, p_to date)
returns integer language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
  from public.staff_leave_years s
  cross join generate_series(p_from, p_to, interval '1 day') g(d)
  where s.id = p_staff_year
    and extract(isodow from g.d)::smallint = any (s.working_days)
    and not exists (select 1 from public.bank_holidays b where b.org_id = s.org_id and b.day = g.d::date)
    and not exists (select 1 from public.leave_closures c
                    where c.leave_year_id = s.leave_year_id and g.d::date between c.starts_on and c.ends_on);
$$;

-- Days taken from a person's allowance by charged club closures.
create or replace function app.closure_days(p_staff_year uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select count(distinct g.d)::integer
  from public.staff_leave_years s
  join public.leave_closures c on c.leave_year_id = s.leave_year_id and c.charged
  cross join generate_series(c.starts_on, c.ends_on, interval '1 day') g(d)
  where s.id = p_staff_year
    and extract(isodow from g.d)::smallint = any (s.working_days)
    and not exists (select 1 from public.bank_holidays b where b.org_id = s.org_id and b.day = g.d::date);
$$;

-- Does any leave day in the range fall outside school holidays?
create or replace function app.outside_school_holidays(p_staff_year uuid, p_from date, p_to date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_leave_years s
    cross join generate_series(p_from, p_to, interval '1 day') g(d)
    where s.id = p_staff_year
      and extract(isodow from g.d)::smallint = any (s.working_days)
      and not exists (select 1 from public.bank_holidays b where b.org_id = s.org_id and b.day = g.d::date)
      and not exists (select 1 from public.leave_closures c
                      where c.leave_year_id = s.leave_year_id and g.d::date between c.starts_on and c.ends_on)
      and not exists (select 1 from public.school_holidays h
                      where h.leave_year_id = s.leave_year_id and g.d::date between h.starts_on and h.ends_on));
$$;

-- ---------------------------------------------------------------------------
-- Requests
-- ---------------------------------------------------------------------------
create type public.leave_status as enum ('pending', 'approved', 'declined', 'withdrawn', 'cancelled');

create table public.leave_requests (
  id                       uuid primary key default gen_random_uuid(),
  org_id                   uuid not null,
  person_id                uuid not null,
  staff_year_id            uuid not null,
  starts_on                date not null,
  ends_on                  date not null,
  days                     integer not null,
  reason                   text check (char_length(reason) <= 500),
  outside_school_holidays  boolean not null default false,
  status                   public.leave_status not null default 'pending',
  cancel_requested         boolean not null default false,
  requested_by             uuid references auth.users (id),
  requested_at             timestamptz not null default now(),
  decided_by               uuid references auth.users (id),
  decided_at               timestamptz,
  decision_note            text check (char_length(decision_note) <= 500),
  check (ends_on >= starts_on),
  foreign key (org_id, staff_year_id) references public.staff_leave_years (org_id, id) on delete cascade,
  foreign key (org_id, person_id) references public.people (org_id, id) on delete cascade
);
create index leave_requests_dates_idx on public.leave_requests (org_id, starts_on, ends_on) where status in ('pending', 'approved');

create or replace function app.prepare_leave_request()
returns trigger language plpgsql set search_path = ''
as $$
declare
  s public.staff_leave_years;
  y public.leave_years;
begin
  select * into s from public.staff_leave_years where id = new.staff_year_id;
  select * into y from public.leave_years where id = s.leave_year_id;
  new.person_id := s.person_id;          -- always the allowance's owner
  new.status := 'pending';
  new.cancel_requested := false;
  new.decided_by := null;
  new.decided_at := null;
  new.decision_note := null;
  new.requested_by := auth.uid();
  new.requested_at := now();

  if new.starts_on < y.starts_on or new.ends_on > y.ends_on then
    raise exception 'Choose dates between % and %', to_char(y.starts_on, 'FMDD Mon YYYY'), to_char(y.ends_on, 'FMDD Mon YYYY');
  end if;
  if new.starts_on < current_date and not app.is_hr(new.org_id) then
    raise exception 'Leave can’t start in the past. Ask HR to record it';
  end if;
  new.days := app.leave_days(new.staff_year_id, new.starts_on, new.ends_on);
  if new.days = 0 then
    raise exception 'Those dates don’t include any of your working days';
  end if;
  if exists (select 1 from public.leave_requests r
             where r.staff_year_id = new.staff_year_id and r.status in ('pending', 'approved')
               and r.starts_on <= new.ends_on and r.ends_on >= new.starts_on) then
    raise exception 'You already have leave requested or booked on some of those days';
  end if;
  new.outside_school_holidays := s.term_time_only
    and app.outside_school_holidays(new.staff_year_id, new.starts_on, new.ends_on);
  return new;
end;
$$;
create trigger leave_requests_prepare before insert on public.leave_requests
  for each row execute function app.prepare_leave_request();

create trigger leave_requests_audit after insert or update on public.leave_requests
  for each row execute function audit.record();
create trigger staff_leave_years_audit after insert or update or delete on public.staff_leave_years
  for each row execute function audit.record();

-- ---------------------------------------------------------------------------
-- Balances
-- ---------------------------------------------------------------------------
create view public.leave_balances with (security_invoker = true) as
select
  s.id as staff_year_id, s.org_id, s.person_id, s.leave_year_id, y.starts_on, y.ends_on,
  s.working_days, s.term_time_only, s.allowance_days, s.carried_over,
  app.closure_days(s.id) as closure_days,
  coalesce(sum(r.days) filter (where r.status = 'approved'), 0)::integer as approved_days,
  coalesce(sum(r.days) filter (where r.status = 'pending'), 0)::integer as pending_days,
  s.allowance_days + s.carried_over - app.closure_days(s.id)
    - coalesce(sum(r.days) filter (where r.status = 'approved'), 0) as remaining_days
from public.staff_leave_years s
join public.leave_years y on y.id = s.leave_year_id
left join public.leave_requests r on r.staff_year_id = s.id
group by s.id, y.id;
grant select on public.leave_balances to authenticated;

-- ---------------------------------------------------------------------------
-- Decisions
-- ---------------------------------------------------------------------------

/** HR approves or declines a request, or a request to cancel approved leave. */
create or replace function public.decide_leave(p_request uuid, p_approve boolean, p_note text default null)
returns public.leave_status
language plpgsql security definer set search_path = ''
as $$
declare
  r public.leave_requests;
  v_remaining numeric;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found or not app.is_hr(r.org_id) then
    raise exception 'Only an HR manager or owner can decide leave' using errcode = '42501';
  end if;
  if r.person_id in (select id from public.people where user_id = auth.uid()) then
    raise exception 'Someone else must decide your own leave';
  end if;

  if r.status = 'pending' then
    if p_approve then
      select remaining_days into v_remaining from public.leave_balances where staff_year_id = r.staff_year_id;
      if v_remaining < r.days then
        raise exception 'Not enough leave left: % days remaining, % requested', v_remaining, r.days;
      end if;
    end if;
    update public.leave_requests
       set status = case when p_approve then 'approved'::public.leave_status else 'declined'::public.leave_status end,
           decided_by = auth.uid(), decided_at = now(), decision_note = left(p_note, 500)
     where id = r.id returning * into r;
  elsif r.status = 'approved' and r.cancel_requested then
    update public.leave_requests
       set status = case when p_approve then 'cancelled'::public.leave_status else status end,
           cancel_requested = false, decided_by = auth.uid(), decided_at = now(), decision_note = left(p_note, 500)
     where id = r.id returning * into r;
  else
    raise exception 'This request has already been decided';
  end if;
  return r.status;
end;
$$;

/** The employee withdraws a pending request, or asks to cancel approved future leave. */
create or replace function public.withdraw_leave(p_request uuid)
returns public.leave_status
language plpgsql security definer set search_path = ''
as $$
declare r public.leave_requests;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found or not app.is_self(r.person_id) then
    raise exception 'Leave request not found' using errcode = '42501';
  end if;
  if r.status = 'pending' then
    update public.leave_requests set status = 'withdrawn' where id = r.id returning * into r;
  elsif r.status = 'approved' and r.starts_on > current_date then
    update public.leave_requests set cancel_requested = true where id = r.id returning * into r;
  else
    raise exception 'This leave can no longer be changed. Speak to HR';
  end if;
  return r.status;
end;
$$;

/** HR cancels approved leave directly (e.g. agreed by phone). */
create or replace function public.cancel_leave(p_request uuid, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_org uuid;
begin
  select org_id into v_org from public.leave_requests where id = p_request;
  if v_org is null or not app.is_hr(v_org) then
    raise exception 'Only an HR manager or owner can cancel leave' using errcode = '42501';
  end if;
  update public.leave_requests
     set status = 'cancelled', cancel_requested = false, decided_by = auth.uid(), decided_at = now(),
         decision_note = left(p_note, 500)
   where id = p_request and status = 'approved';
  if not found then raise exception 'Only approved leave can be cancelled'; end if;
end;
$$;

revoke all on function public.decide_leave(uuid, boolean, text), public.withdraw_leave(uuid),
  public.cancel_leave(uuid, text) from public, anon;
grant execute on function public.decide_leave(uuid, boolean, text), public.withdraw_leave(uuid),
  public.cancel_leave(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.leave_years enable row level security;
alter table public.leave_closures enable row level security;
alter table public.school_holidays enable row level security;
alter table public.bank_holidays enable row level security;
alter table public.staff_leave_years enable row level security;
alter table public.leave_requests enable row level security;

-- Club calendars: HR manage them; the club's own staff can read them.
create policy leave_years_read on public.leave_years for select to authenticated
  using (app.is_hr(org_id) or app.is_staff_of(org_id));
create policy leave_years_write on public.leave_years for all to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));
create policy closures_read on public.leave_closures for select to authenticated
  using (app.is_hr(org_id) or app.is_staff_of(org_id));
create policy closures_write on public.leave_closures for all to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));
create policy school_holidays_read on public.school_holidays for select to authenticated
  using (app.is_hr(org_id) or app.is_staff_of(org_id));
create policy school_holidays_write on public.school_holidays for all to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));
create policy bank_holidays_read on public.bank_holidays for select to authenticated
  using (app.is_hr(org_id) or app.is_staff_of(org_id));
create policy bank_holidays_write on public.bank_holidays for all to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));

create policy staff_years_read on public.staff_leave_years for select to authenticated
  using (app.is_hr(org_id) or app.is_self(person_id));
create policy staff_years_write on public.staff_leave_years for all to authenticated
  using (app.is_hr(org_id)) with check (app.is_hr(org_id));

create policy leave_requests_read on public.leave_requests for select to authenticated
  using (app.is_hr(org_id) or app.is_self(person_id));
create policy leave_requests_insert on public.leave_requests for insert to authenticated
  with check (app.is_hr(org_id)
              or exists (select 1 from public.staff_leave_years s
                         where s.id = leave_requests.staff_year_id and s.org_id = leave_requests.org_id
                           and app.is_self(s.person_id)));
-- No updates or deletes: decisions go through the functions above.
revoke update, delete on public.leave_requests from authenticated, anon;
