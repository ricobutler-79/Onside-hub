-- Onside Hub v2 — the club's own settings ("sites") and operations access
--
-- Sites are the places the club itself runs (e.g. Brookhurst, Coten End). Pulse
-- reports, school profit share and the rota all hang off them. (Franchisees'
-- settings are separate: see franchise_settings.)
--
-- Operations access (memberships.can_operations) covers Pulse and the rota.
-- Owners always have it.

create or replace function app.is_operations(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid()
      and (m.role = 'owner' or m.can_operations)
      and app.mfa_verified());
$$;

-- Any member of the club (any role, any sign-in level) — for harmless lists like site names.
create or replace function app.is_member(p_org uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid()); $$;

grant execute on function app.is_operations(uuid), app.is_member(uuid) to authenticated;

create type public.site_kind as enum ('wraparound', 'school_coaching', 'holiday_club', 'other');

create table public.sites (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organisations (id) on delete cascade,
  name              text not null check (char_length(name) between 2 and 80),
  kind              public.site_kind not null default 'wraparound',
  -- Pulse: switch off "full session" alerts where booking limits are used to close sales
  capacity_alerts   boolean not null default true,
  alerts_note       text check (char_length(alerts_note) <= 300),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  unique (org_id, id)
);
create unique index sites_name_idx on public.sites (org_id, lower(name));

create trigger sites_audit after insert or update on public.sites
  for each row execute function audit.record();

alter table public.sites enable row level security;
create policy sites_read on public.sites for select to authenticated
  using (app.is_member(org_id) or app.is_staff_of(org_id));
create policy sites_write on public.sites for insert to authenticated
  with check (app.is_operations(org_id) or app.is_finance(org_id));
create policy sites_update on public.sites for update to authenticated
  using (app.is_operations(org_id) or app.is_finance(org_id))
  with check (app.is_operations(org_id) or app.is_finance(org_id));
revoke delete on public.sites from authenticated, anon;
