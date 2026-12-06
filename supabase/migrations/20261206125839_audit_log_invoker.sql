-- Onside Hub v2 — audit log view runs as the reader (Supabase linter 0010)
--
-- public.audit_log used to run with its owner's rights and filter rows itself.
-- Now it runs with the reader's rights, and row level security on audit.events
-- decides: HR managers and owners see their own club's history, nobody else
-- sees any. Nobody can insert, change or delete history directly; the audit
-- trigger (security definer) still writes it.

grant usage on schema audit to authenticated;
grant select on audit.events to authenticated;
revoke insert, update, delete, truncate on audit.events from authenticated, anon;

alter table audit.events enable row level security;
create policy audit_events_hr_read on audit.events for select to authenticated
  using (app.is_hr(org_id));

alter view public.audit_log set (security_invoker = true);
