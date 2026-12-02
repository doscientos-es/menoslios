-- Persist the structured part of the client fiscal address, separately from any service centre.
alter table public.clients
  add column billing_postal_code text not null default '' check (char_length(billing_postal_code) <= 32),
  add column billing_city text not null default '' check (char_length(billing_city) <= 160);

create function app_private.estimate_client_fiscal(p_client public.clients) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'name', btrim(p_client.name),
    'taxId', btrim(p_client.tax_id),
    'address', coalesce(nullif(btrim(p_client.billing_address), ''), billing.address, ''),
    'postalCode', coalesce(nullif(btrim(p_client.billing_postal_code), ''), billing.postal_code, ''),
    'city', coalesce(nullif(btrim(p_client.billing_city), ''), billing.city, '')
  )
  from (select 1) as scope
  left join lateral (
    select min(l.address) as address, min(l.postal_code) as postal_code, min(l.city) as city
    from public.service_locations l
    where l.tenant_id=p_client.tenant_id and l.client_id=p_client.id and l.active
      and l.kind in ('billing','both')
      and (btrim(p_client.billing_address) = '' or btrim(p_client.billing_address) = btrim(l.address))
    having count(*)=1
  ) as billing on true;
$$;

create function app_private.missing_estimate_fiscal(p_fiscal jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_agg(k order by ord), '[]'::jsonb)
  from unnest(array['name','taxId','address','postalCode','city']) with ordinality as item(k,ord)
  where coalesce(btrim(p_fiscal ->> k), '') = '';
$$;

create function app_private.estimate_fiscal_requirements(p_tenant uuid, p_estimate uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select app_private.missing_estimate_fiscal(app_private.estimate_client_fiscal(c))
  from public.estimates e
  join public.clients c on c.id=e.client_id and c.tenant_id=e.tenant_id
  where e.id=p_estimate and e.tenant_id=p_tenant;
$$;

create function public.estimate_acceptance_fiscal_requirements(p_tenant_id uuid,p_estimate_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.has_role(
    p_tenant_id, array['owner','admin','editor']::public.app_role[]
  ) then raise exception 'No tienes permiso para aceptar presupuestos' using errcode='42501'; end if;
  return app_private.estimate_fiscal_requirements(p_tenant_id,p_estimate_id);
end;
$$;

create function public.public_estimate_fiscal_requirements(p_public_token uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select app_private.estimate_fiscal_requirements(e.tenant_id,e.id)
  from public.estimates e
  where e.public_token=p_public_token and e.status='sent'
    and e.valid_until >= (now() at time zone 'UTC')::date
    and exists (select 1 from public.estimate_publications p
      where p.estimate_id=e.id and p.tenant_id=e.tenant_id);
$$;

-- Caller has validated the estimate; locking its client row serializes all acceptances for it.
create function app_private.prepare_estimate_client_fiscal(p_tenant uuid,p_client uuid,p_input jsonb,p_service_address text default null)
returns void language plpgsql set search_path = ''
as $$
declare
  c public.clients%rowtype;
  fiscal jsonb;
  missing jsonb;
  k text;
  v jsonb;
  limit_chars integer;
  centre_address text;
begin
  select * into c from public.clients where id=p_client and tenant_id=p_tenant for update;
  if not found then raise exception 'Cliente no encontrado' using errcode='P0002'; end if;
  fiscal := app_private.estimate_client_fiscal(c);
  if p_input is not null then
    if jsonb_typeof(p_input) <> 'object' or octet_length(p_input::text) > 4000 then
      raise exception 'Datos fiscales no válidos' using errcode='22023';
    end if;
    for k,v in select key,value from jsonb_each(p_input) loop
      limit_chars := case k when 'name' then 160 when 'taxId' then 60 when 'address' then 500
        when 'postalCode' then 32 when 'city' then 160 else 0 end;
      if limit_chars = 0 or jsonb_typeof(v) <> 'string'
         or char_length(btrim(v #>> '{}')) > limit_chars then
        raise exception 'Datos fiscales no válidos' using errcode='22023';
      end if;
      -- A public link or stale office form can never overwrite a stored value.
      if coalesce(fiscal ->> k,'') = '' then
        fiscal := jsonb_set(fiscal,array[k],to_jsonb(btrim(v #>> '{}')),true);
      end if;
    end loop;
  end if;
  missing := app_private.missing_estimate_fiscal(fiscal);
  if jsonb_array_length(missing) > 0 then
    raise exception 'Completa los datos fiscales del cliente' using errcode='P0422', detail=missing::text;
  end if;
  if row(c.name,c.tax_id,c.billing_address,c.billing_postal_code,c.billing_city) is distinct from
    row(fiscal->>'name',fiscal->>'taxId',fiscal->>'address',fiscal->>'postalCode',fiscal->>'city') then
    update public.clients set name=fiscal->>'name',tax_id=fiscal->>'taxId',
      billing_address=fiscal->>'address',billing_postal_code=fiscal->>'postalCode',
      billing_city=fiscal->>'city'
      where id=c.id and tenant_id=c.tenant_id;
  end if;
  if not exists (select 1 from public.service_locations l
    where l.tenant_id=c.tenant_id and l.client_id=c.id and l.active and l.kind in ('service','both')) then
    centre_address := coalesce(nullif(btrim(p_service_address), ''), nullif(btrim(c.address), ''), fiscal->>'address');
    insert into public.service_locations (tenant_id,client_id,name,kind,address,postal_code,city)
    values (c.tenant_id,c.id,'Centro principal',
      case when centre_address=fiscal->>'address' then 'both' else 'service' end,
      centre_address,
      case when centre_address=fiscal->>'address' then fiscal->>'postalCode' else '' end,
      case when centre_address=fiscal->>'address' then fiscal->>'city' else '' end);

  end if;
end;
$$;

create function app_private.guard_estimate_acceptance_fiscal() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status is distinct from 'accepted' and new.status='accepted' then
    perform app_private.prepare_estimate_client_fiscal(new.tenant_id,new.client_id,null,
      (select p.snapshot #>> '{client,address}' from public.estimate_publications p
       where p.estimate_id=new.id and p.tenant_id=new.tenant_id));
  end if;
  return new;
end;
$$;


create function public.accept_estimate_manually_with_fiscal(
  p_tenant_id uuid,p_estimate_id uuid,p_operation_id uuid,p_accepted_by text,
  p_evidence_description text,p_fiscal jsonb default null
) returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare e public.estimates%rowtype;
begin
  if (select auth.uid()) is null or not public.has_role(
    p_tenant_id, array['owner','admin','editor']::public.app_role[]
  ) then raise exception 'No tienes permiso para aceptar presupuestos' using errcode='42501'; end if;
  if not public.tenant_can_write(p_tenant_id) then
    raise exception 'La empresa no puede aceptar presupuestos' using errcode='P0402';
  end if;
  select * into e from public.estimates where id=p_estimate_id and tenant_id=p_tenant_id for update;
  if found and e.status='sent' then
    perform app_private.prepare_estimate_client_fiscal(e.tenant_id,e.client_id,p_fiscal,
      (select p.snapshot #>> '{client,address}' from public.estimate_publications p
       where p.estimate_id=e.id and p.tenant_id=e.tenant_id));
  end if;
  return public.accept_estimate_manually(
    p_tenant_id,p_estimate_id,p_operation_id,p_accepted_by,p_evidence_description
  );
end;
$$;

create function public.accept_public_estimate_with_fiscal(
  p_public_token uuid,p_responded_by text,p_signature jsonb,p_fiscal jsonb default null
) returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare e public.estimates%rowtype; accepted_at timestamptz;
begin
  if p_responded_by is null or char_length(btrim(p_responded_by)) not between 2 and 120
     or p_signature is null or jsonb_typeof(p_signature) is distinct from 'array' then
    raise exception 'Datos de aceptación inválidos' using errcode='22023';
  end if;
  select * into e from public.estimates
  where public_token=p_public_token for update;
  if not found then raise exception 'Presupuesto no encontrado' using errcode='P0002'; end if;
  if e.status <> 'sent' then raise exception 'Ya respondido' using errcode='P0409'; end if;
  if e.valid_until < (now() at time zone 'UTC')::date then
    raise exception 'Presupuesto caducado' using errcode='P0410';
  end if;
  if not exists (select 1 from public.estimate_publications p
    where p.estimate_id=e.id and p.tenant_id=e.tenant_id) then
    raise exception 'Falta la publicación' using errcode='P0409';
  end if;
  perform app_private.prepare_estimate_client_fiscal(e.tenant_id,e.client_id,p_fiscal,
      (select p.snapshot #>> '{client,address}' from public.estimate_publications p
       where p.estimate_id=e.id and p.tenant_id=e.tenant_id));
  accepted_at := clock_timestamp();
  update public.estimates set status='accepted',responded_at=accepted_at,
    responded_by=btrim(p_responded_by),responded_signature=p_signature
  where id=e.id and tenant_id=e.tenant_id;
  return accepted_at;
end;
$$;

-- Use the only active service centre as a safe default on conversion. With several, keep the picker.
create function app_private.default_accepted_work_location() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.origin_estimate_id is not null and new.location_id is null then
    select (array_agg(l.id))[1] into new.location_id
    from public.service_locations l
    where l.tenant_id=new.tenant_id and l.client_id=new.client_id and l.active
      and l.kind in ('service','both')
    having count(*)=1;
  end if;
  return new;
end;
$$;
create trigger work_orders_default_accepted_location before insert on public.work_orders
  for each row execute function app_private.default_accepted_work_location();

revoke all on function app_private.estimate_client_fiscal(public.clients),
  app_private.missing_estimate_fiscal(jsonb),
  app_private.estimate_fiscal_requirements(uuid,uuid),
  app_private.prepare_estimate_client_fiscal(uuid,uuid,jsonb,text),
  app_private.guard_estimate_acceptance_fiscal(), app_private.default_accepted_work_location()
  from public, anon, authenticated;
revoke all on function public.estimate_acceptance_fiscal_requirements(uuid,uuid),
  public.accept_estimate_manually_with_fiscal(uuid,uuid,uuid,text,text,jsonb),
  public.public_estimate_fiscal_requirements(uuid),
  public.accept_public_estimate_with_fiscal(uuid,text,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.estimate_acceptance_fiscal_requirements(uuid,uuid),
  public.accept_estimate_manually_with_fiscal(uuid,uuid,uuid,text,text,jsonb) to authenticated;
grant execute on function public.public_estimate_fiscal_requirements(uuid),
  public.accept_public_estimate_with_fiscal(uuid,text,jsonb,jsonb) to service_role;
