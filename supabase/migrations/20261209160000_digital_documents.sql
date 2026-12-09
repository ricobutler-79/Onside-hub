-- Digital starter documents: Training Agreement, Restrictive Covenant Guidance and the Employee Handbook.
--
-- 1. The Employee Handbook is about 111,000 characters, over the old 100,000 limit on template text.
--    Raise the limit (a signed copy stores the text it was sent with, so it needs no limit of its own).
-- 2. A Training Agreement is signed like a contract (countersigned by HR) but is not the employment
--    contract, so signing it must not tick the "contract complete" recruitment step.
-- No policy, trigger or grant changes; templates and signature requests are still only written by their functions.

alter table public.document_templates drop constraint document_templates_body_check;
alter table public.document_templates
  add constraint document_templates_body_check check (char_length(body) between 1 and 400000);

create or replace function app.complete_paperwork_tasks(p_request public.signature_requests)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_request.application_id is null then return; end if;
  if p_request.kind = 'contract' then
    -- Only the employment contract completes the step; a training agreement is separate.
    if p_request.title !~* '^\s*training agreement' then
      update public.application_tasks set status = 'done'
       where application_id = p_request.application_id and key = 'contract_complete' and status <> 'done';
    end if;
  elsif not exists (select 1 from public.signature_requests r
                    where r.application_id = p_request.application_id and r.kind = 'policy'
                      and r.status in ('awaiting_employee', 'awaiting_employer')) then
    update public.application_tasks set status = 'done'
     where application_id = p_request.application_id and key = 'employment_policies' and status <> 'done';
  end if;
end;
$$;
