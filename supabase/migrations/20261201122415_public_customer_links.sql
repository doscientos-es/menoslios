-- Customer estimate change requests are independent from accept/reject responses.
create table public.estimate_change_requests (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null unique,
  tenant_id uuid not null,
  estimate_id uuid not null,
  requester_name text not null check (char_length(requester_name) between 2 and 120),
  message text not null check (char_length(message) between 2 and 1000),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete restrict,
  foreign key (estimate_id, tenant_id)
    references public.estimates (id, tenant_id) on delete restrict,
  check ((reviewed_at is null and reviewed_by is null)
    or (reviewed_at is not null and reviewed_by is not null))
);
create index estimate_change_requests_estimate_idx
  on public.estimate_change_requests (tenant_id, estimate_id, created_at desc);
create unique index estimate_change_requests_one_pending_idx
  on public.estimate_change_requests (estimate_id) where reviewed_at is null;
alter table public.estimate_change_requests enable row level security;
revoke all on public.estimate_change_requests from public, anon, authenticated;
grant select on public.estimate_change_requests to authenticated, service_role;
create policy estimate_change_requests_select on public.estimate_change_requests
  for select to authenticated using (
    public.has_role(tenant_id, array['owner', 'admin']::public.app_role[])
  );

-- Serialize public requests and retries, and never store the customer's bearer token.
create function public.create_public_estimate_change_request(
  p_tenant_id uuid, p_estimate_id uuid, p_public_token uuid, p_operation_id uuid,
  p_requester_name text, p_message text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  target public.estimates%rowtype;
  prior public.estimate_change_requests%rowtype;
  request_id uuid;
begin
  if p_tenant_id is null or p_estimate_id is null or p_public_token is null
     or p_operation_id is null or p_requester_name is null or p_message is null
     or pg_catalog.char_length(pg_catalog.btrim(p_requester_name)) not between 2 and 120
     or pg_catalog.char_length(pg_catalog.btrim(p_message)) not between 2 and 1000 then
    raise exception 'Datos de la solicitud inválidos' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('estimate-change:' || p_estimate_id::text, 0));
  select * into prior from public.estimate_change_requests
    where operation_id = p_operation_id;
  if found then
    if prior.tenant_id <> p_tenant_id or prior.estimate_id <> p_estimate_id
       or prior.requester_name <> pg_catalog.btrim(p_requester_name)
       or prior.message <> pg_catalog.btrim(p_message) then
      raise exception 'La clave de operación ya se utilizó con otros datos'
        using errcode = '23505';
    end if;
    return pg_catalog.jsonb_build_object('id', prior.id, 'created', false);
  end if;
  select * into target from public.estimates
    where id = p_estimate_id and tenant_id = p_tenant_id for update;
  if not found or target.public_token <> p_public_token then
    raise exception 'Presupuesto no encontrado' using errcode = 'P0002';
  end if;
  if target.status <> 'sent' then
    raise exception 'El presupuesto ya tiene una respuesta' using errcode = 'P0409';
  end if;
  if target.valid_until < current_date then
    raise exception 'El presupuesto ha caducado' using errcode = '22023';
  end if;
  if exists (select 1 from public.estimate_change_requests
    where estimate_id = p_estimate_id and reviewed_at is null) then
    raise exception 'Ya hay una solicitud de cambios pendiente' using errcode = 'P0409';
  end if;
  insert into public.estimate_change_requests (
    operation_id, tenant_id, estimate_id, requester_name, message
  ) values (
    p_operation_id, p_tenant_id, p_estimate_id,
    pg_catalog.btrim(p_requester_name), pg_catalog.btrim(p_message)
  ) returning id into request_id;
  return pg_catalog.jsonb_build_object('id', request_id, 'created', true);
end;
$$;
revoke all on function public.create_public_estimate_change_request(
  uuid, uuid, uuid, uuid, text, text
) from public, anon, authenticated;
grant execute on function public.create_public_estimate_change_request(
  uuid, uuid, uuid, uuid, text, text
) to service_role;

-- Do not let an estimate be accepted or rejected while a customer request is awaiting review.
create function public.block_estimate_response_with_pending_changes() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'sent' and new.status is distinct from old.status
     and exists (select 1 from public.estimate_change_requests
       where estimate_id = old.id and tenant_id = old.tenant_id and reviewed_at is null) then
    raise exception 'Resuelve la solicitud de cambios antes de responder al presupuesto'
      using errcode = 'P0409';
  end if;
  return new;
end;
$$;
create trigger estimates_block_pending_change_response
  before update of status on public.estimates
  for each row execute function public.block_estimate_response_with_pending_changes();
revoke all on function public.block_estimate_response_with_pending_changes()
  from public, anon, authenticated;

create function public.resolve_estimate_change_request(
  p_tenant_id uuid, p_request_id uuid
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare target public.estimate_change_requests%rowtype;
begin
  if p_tenant_id is null or p_request_id is null then
    raise exception 'Solicitud inválida' using errcode = '22023';
  end if;
  if (select auth.uid()) is null or not public.has_role(p_tenant_id,
    array['owner', 'admin']::public.app_role[]) then
    raise exception 'No tienes permiso para resolver solicitudes de cambios' using errcode = '42501';
  end if;
  if not public.tenant_can_write(p_tenant_id) then
    raise exception 'La empresa no puede resolver solicitudes' using errcode = 'P0402';
  end if;
  select * into target from public.estimate_change_requests
    where id = p_request_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'Solicitud no encontrada' using errcode = 'P0002'; end if;
  if target.reviewed_at is not null then return true; end if;
  update public.estimate_change_requests
    set reviewed_at = clock_timestamp(), reviewed_by = (select auth.uid())
    where id = p_request_id;
  return true;
end;
$$;
revoke all on function public.resolve_estimate_change_request(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.resolve_estimate_change_request(uuid, uuid)
  to authenticated;

-- Invoice links point to the immutable invoice snapshot; only their bearer hash is retained.
create table public.invoice_public_links (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null unique,
  tenant_id uuid not null,
  invoice_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_operation_id uuid unique,
  foreign key (invoice_id, tenant_id)
    references public.invoices (id, tenant_id) on delete restrict,
  check ((revoked_at is null and revoked_by is null and revoke_operation_id is null)
    or (revoked_at is not null and revoked_by is not null and revoke_operation_id is not null))
);
create index invoice_public_links_invoice_idx
  on public.invoice_public_links (tenant_id, invoice_id, created_at desc);
alter table public.invoice_public_links enable row level security;
revoke all on public.invoice_public_links from public, anon, authenticated;
grant select on public.invoice_public_links to authenticated, service_role;
create policy invoice_public_links_select on public.invoice_public_links
  for select to authenticated using (
    public.has_role(tenant_id, array['owner', 'admin']::public.app_role[])
  );

create function public.create_invoice_public_link(
  p_tenant_id uuid, p_invoice_id uuid, p_token text,
  p_expires_at timestamptz, p_operation_id uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare prior public.invoice_public_links%rowtype; new_id uuid; token_digest text;
begin
  if p_tenant_id is null or p_invoice_id is null or p_operation_id is null
     or p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_expires_at is null then
    raise exception 'Datos del enlace inválidos' using errcode = '22023';
  end if;
  if (select auth.uid()) is null or not public.has_role(p_tenant_id,
    array['owner', 'admin']::public.app_role[]) then
    raise exception 'No tienes permiso para compartir la factura' using errcode = '42501';
  end if;
  token_digest := pg_catalog.encode(extensions.digest(p_token, 'sha256'), 'hex');
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_operation_id::text, 0));
  select * into prior from public.invoice_public_links where operation_id = p_operation_id;
  if found then
    if prior.tenant_id <> p_tenant_id or prior.invoice_id <> p_invoice_id
       or prior.token_hash <> token_digest or prior.expires_at <> p_expires_at then
      raise exception 'La clave de operación ya se utilizó con otros datos' using errcode = '23505';
    end if;
    return prior.id;
  end if;
  if p_expires_at <= clock_timestamp()
     or p_expires_at > clock_timestamp() + interval '90 days' then
    raise exception 'Datos del enlace inválidos' using errcode = '22023';
  end if;
  if not public.tenant_can_write(p_tenant_id) then
    raise exception 'La empresa no puede crear enlaces' using errcode = 'P0402';
  end if;
  if not exists (select 1 from public.invoices
    where id = p_invoice_id and tenant_id = p_tenant_id) then
    raise exception 'Factura no encontrada' using errcode = 'P0002';
  end if;
  insert into public.invoice_public_links
    (operation_id, tenant_id, invoice_id, token_hash, expires_at, created_by)
  values (p_operation_id, p_tenant_id, p_invoice_id, token_digest, p_expires_at, (select auth.uid()))
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.create_invoice_public_link(uuid, uuid, text, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.create_invoice_public_link(uuid, uuid, text, timestamptz, uuid)
  to authenticated;

create function public.revoke_invoice_public_link(
  p_tenant_id uuid, p_link_id uuid, p_operation_id uuid
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare target public.invoice_public_links%rowtype;
begin
  if p_tenant_id is null or p_link_id is null or p_operation_id is null then
    raise exception 'Datos de revocación inválidos' using errcode = '22023';
  end if;
  if (select auth.uid()) is null or not public.has_role(p_tenant_id,
    array['owner', 'admin']::public.app_role[]) then
    raise exception 'No tienes permiso para revocar el enlace' using errcode = '42501';
  end if;
  select * into target from public.invoice_public_links
    where id = p_link_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'Enlace no encontrado' using errcode = 'P0002'; end if;
  if target.revoked_at is not null then
    if target.revoke_operation_id <> p_operation_id then
      raise exception 'Este enlace ya fue revocado' using errcode = 'P0409';
    end if;
    return true;
  end if;
  update public.invoice_public_links
    set revoked_at = clock_timestamp(), revoked_by = (select auth.uid()),
      revoke_operation_id = p_operation_id
    where id = p_link_id;
  return true;
end;
$$;
revoke all on function public.revoke_invoice_public_link(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.revoke_invoice_public_link(uuid, uuid, uuid)
  to authenticated;
