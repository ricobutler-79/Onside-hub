-- What must be done before someone can start (decided by the owner, 6 Dec 2026):
-- identity, right to work and DBS verified, and the children's barred list check.
-- The barred list counts as done once the DBS check is verified, because Onside's
-- DBS checks are enhanced checks that include the children's barred list.
-- Recruitment steps, references and the safeguarding declaration are still tracked
-- on the application but no longer block the start.

create or replace function app.start_check(p_type public.check_type)
returns boolean language sql immutable set search_path = ''
as $$ select p_type in ('identity', 'right_to_work', 'dbs', 'barred_list'); $$;

create or replace function public.start_blockers(p_application uuid)
returns text[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_app public.applications;
  v_blockers text[] := '{}';
  v_dbs_verified boolean;
begin
  select * into v_app from public.applications where id = p_application;
  if not found or not app.is_recruiter(v_app.org_id) then
    raise exception 'Application not found' using errcode = '42501';
  end if;

  select exists (select 1 from public.checks c
                 where c.person_id = v_app.person_id and c.type = 'dbs' and c.status = 'verified')
    into v_dbs_verified;

  select v_blockers || coalesce(array_agg('Check: ' || app.check_label(c.type) order by c.type), '{}') into v_blockers
  from public.checks c
  where c.person_id = v_app.person_id
    and app.start_check(c.type)
    and c.status <> 'verified'
    and not (c.type = 'barred_list' and v_dbs_verified);

  if v_app.outcome in ('rejected', 'withdrawn') then
    v_blockers := v_blockers || format('Application is %s', v_app.outcome);
  end if;
  return v_blockers;
end;
$$;

-- Clearance is withdrawn only when one of the start checks stops being verified.
create or replace function app.revoke_clearance_on_check_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if app.start_check(new.type)
     and old.status in ('verified','not_required') and new.status not in ('verified','not_required') then
    update public.applications
       set start_approved_at = null,
           start_approved_by = null,
           approval_revoked_reason = format('%s check changed to "%s" on %s',
             app.check_label(new.type), replace(new.status::text, '_', ' '), to_char(now(), 'DD Mon YYYY'))
     where person_id = new.person_id and start_approved_at is not null;
  end if;
  return new;
end;
$$;
