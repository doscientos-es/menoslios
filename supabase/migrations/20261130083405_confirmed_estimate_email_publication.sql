-- This RPC commits only the exact reviewed publication. The Edge handler authenticates
-- and validates its confirmation token before calling; nothing here sends mail.
create function public.publish_confirmed_estimate_email(
  p_tenant_id uuid,
  p_estimate_id uuid,
  p_actor_id uuid,
  p_expected_updated_at timestamptz,
  p_expected_email text,
  p_reviewed_snapshot jsonb
) returns void
language plpgsql security invoker
set search_path = ''
as $$
declare
  changed_id uuid;
  actual_snapshot jsonb;
begin
  if p_reviewed_snapshot is null or nullif(btrim(p_expected_email), '') is null then
    raise exception 'A reviewed snapshot and recipient are required' using errcode = '22023';
  end if;

  perform 1 from public.memberships
  where tenant_id = p_tenant_id and user_id = p_actor_id and role = 'admin'
  for share;
  if not found then
    raise exception 'Administrator membership required' using errcode = '42501';
  end if;

  -- Keep the reviewed recipient stable throughout the publication transition.
  perform 1 from public.clients c
  join public.estimates e on e.tenant_id = c.tenant_id and e.client_id = c.id
  where e.id = p_estimate_id and e.tenant_id = p_tenant_id
    and btrim(c.email) = p_expected_email
  for share of c;
  if not found then
    raise exception 'Reviewed estimate or recipient changed' using errcode = 'P0409';
  end if;

  update public.estimates
  set status = 'sent'
  where id = p_estimate_id and tenant_id = p_tenant_id
    and status = 'draft' and updated_at = p_expected_updated_at
  returning id into changed_id;
  if changed_id is null then
    raise exception 'Reviewed estimate or recipient changed' using errcode = 'P0409';
  end if;

  -- Read what the existing trigger actually captured, not a re-render of a mutable draft.
  select p.snapshot into actual_snapshot
  from public.estimate_publications p
  where p.estimate_id = p_estimate_id and p.tenant_id = p_tenant_id;
  if actual_snapshot is null or
     (actual_snapshot #- '{estimate,status}') is distinct from
     (p_reviewed_snapshot #- '{estimate,status}') then
    raise exception 'Published snapshot did not match review' using errcode = 'P0409';
  end if;
end;
$$;

revoke all on function public.publish_confirmed_estimate_email(
  uuid, uuid, uuid, timestamptz, text, jsonb
) from public, anon, authenticated;
grant execute on function public.publish_confirmed_estimate_email(
  uuid, uuid, uuid, timestamptz, text, jsonb
) to service_role;
