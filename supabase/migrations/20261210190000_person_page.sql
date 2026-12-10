-- Speed: everything a person's record page shows, in one round trip instead of thirteen.
-- SECURITY INVOKER: it runs as the signed-in user, so row level security applies to every table
-- exactly as before (recruiters still get nothing from the HR-only tables). It adds no access.

create or replace function public.person_page(p_org uuid, p_person uuid)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'person', (select to_jsonb(p) from public.people p where p.org_id = p_org and p.id = p_person),
    'checks', coalesce((select jsonb_agg(to_jsonb(c) order by c.type) from public.checks c
                        where c.org_id = p_org and c.person_id = p_person), '[]'),
    'documents', coalesce((select jsonb_agg(to_jsonb(d) order by d.uploaded_at desc) from public.documents d
                           where d.org_id = p_org and d.person_id = p_person), '[]'),
    'applications', coalesce((select jsonb_agg(jsonb_build_object(
                                'id', a.id, 'stage', a.stage, 'outcome', a.outcome,
                                'start_approved_at', a.start_approved_at, 'created_at', a.created_at,
                                'vacancies', case when v.id is null then null else jsonb_build_object('title', v.title) end)
                              order by a.created_at desc)
                              from public.applications a
                              left join public.vacancies v on v.id = a.vacancy_id
                              where a.org_id = p_org and a.person_id = p_person), '[]'),
    'vacancies', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title) order by v.title)
                           from public.vacancies v where v.org_id = p_org and v.is_open), '[]'),
    'screenings', coalesce((select jsonb_agg(to_jsonb(s) order by s.requested_at desc) from public.screening_requests s
                            where s.org_id = p_org and s.person_id = p_person), '[]'),
    'zinc_package', (select z.package_name from public.zinc_connections z where z.org_id = p_org limit 1),
    'signatures', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'version', r.version,
                                'status', r.status, 'sent_at', r.sent_at) order by r.sent_at desc)
                            from public.signature_requests r where r.org_id = p_org and r.person_id = p_person), '[]'),
    -- Titles only: the full text is fetched separately, and only when sending one.
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'kind', t.kind,
                               'version', t.version) order by t.title)
                           from public.document_templates t where t.org_id = p_org and t.is_active), '[]'),
    'details', (select to_jsonb(pd) from public.person_details pd where pd.org_id = p_org and pd.person_id = p_person),
    'qualifications', coalesce((select jsonb_agg(to_jsonb(q) order by q.expires_on asc nulls last, q.title)
                                from public.qualifications q where q.org_id = p_org and q.person_id = p_person), '[]'),
    'exemptions', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'person_id', e.person_id, 'item', e.item,
                                'reason', e.reason, 'created_at', e.created_at))
                            from public.passport_exemptions e where e.org_id = p_org and e.person_id = p_person), '[]'),
    'opens', coalesce((select jsonb_agg(jsonb_build_object('document_id', o.document_id, 'opened_at', o.opened_at)
                           order by o.opened_at desc)
                       from (select * from public.document_opens o where o.org_id = p_org and o.person_id = p_person
                             order by o.opened_at desc limit 500) o), '[]')
  );
$$;

revoke all on function public.person_page(uuid, uuid) from public, anon;
grant execute on function public.person_page(uuid, uuid) to authenticated;
