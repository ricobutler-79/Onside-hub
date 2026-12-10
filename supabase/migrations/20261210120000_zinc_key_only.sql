-- Zinc: the API key is enough to connect.
--
-- The webhook signing token only proves that an automatic "this check changed" message came from
-- Zinc. Without one, the hub refuses those messages (the webhook route answers 401) and HR press
-- Refresh on the person's record to fetch the latest result. Sending checks, fetching results and
-- downloading reports all use the API key alone. Adding the token later turns automatic updates on.
--
-- Replacing the key with no token keeps any token already stored.

alter table public.zinc_connections alter column signing_secret_id drop not null;

create or replace function public.connect_zinc(p_org uuid, p_api_key text, p_signing_secret text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.zinc_connections;
  v_signing text := nullif(btrim(coalesce(p_signing_secret, '')), '');
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can connect Zinc' using errcode = '42501';
  end if;
  if char_length(coalesce(p_api_key, '')) not between 16 and 500 or p_api_key ~ '\s'
     or (v_signing is not null and (char_length(v_signing) not between 16 and 500 or v_signing ~ '\s')) then
    raise exception 'The API key or signing token doesn''t look right';
  end if;

  select * into v_row from public.zinc_connections where org_id = p_org for update;
  if found then
    perform vault.update_secret(v_row.api_key_secret_id, p_api_key);
    if v_signing is not null then
      if v_row.signing_secret_id is null then
        update public.zinc_connections
           set signing_secret_id = vault.create_secret(v_signing, 'zinc_signing_' || p_org, 'Zinc webhook signing token')
         where org_id = p_org;
      else
        perform vault.update_secret(v_row.signing_secret_id, v_signing);
      end if;
    end if;
    update public.zinc_connections
       set connected_by = auth.uid(), updated_at = now(), package_id = null, package_name = null
     where org_id = p_org;
  else
    insert into public.zinc_connections (org_id, api_key_secret_id, signing_secret_id, connected_by)
    values (
      p_org,
      vault.create_secret(p_api_key, 'zinc_api_key_' || p_org, 'Zinc API key'),
      case when v_signing is not null
           then vault.create_secret(v_signing, 'zinc_signing_' || p_org, 'Zinc webhook signing token') end,
      auth.uid());
  end if;
end;
$$;

create or replace function public.disconnect_zinc(p_org uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_row public.zinc_connections;
begin
  if not app.is_owner(p_org) then
    raise exception 'Only the club owner can disconnect Zinc' using errcode = '42501';
  end if;
  delete from public.zinc_connections where org_id = p_org returning * into v_row;
  if found then
    delete from vault.secrets where id in (v_row.api_key_secret_id, v_row.signing_secret_id);
  end if;
end;
$$;

-- signing_secret is now null when no token has been added.
create or replace function public.zinc_credentials(p_org uuid)
returns table (api_key text, signing_secret text, package_id text, package_name text)
language sql stable security definer set search_path = ''
as $$
  select k.decrypted_secret, s.decrypted_secret, c.package_id, c.package_name
  from public.zinc_connections c
  join vault.decrypted_secrets k on k.id = c.api_key_secret_id
  left join vault.decrypted_secrets s on s.id = c.signing_secret_id
  where c.org_id = p_org;
$$;
