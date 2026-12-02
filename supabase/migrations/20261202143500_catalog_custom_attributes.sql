-- Organization-level definitions; column order/visibility is a browser preference.
create table public.catalog_attribute_definitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  label text not null check (label = btrim(label) and char_length(label) between 1 and 80),
  value_type text not null check (value_type in ('text', 'number', 'boolean', 'list', 'url')),
  created_at timestamptz not null default now()
);

create unique index catalog_attribute_definitions_tenant_label
  on public.catalog_attribute_definitions (tenant_id, lower(label));

alter table public.catalog_attribute_definitions enable row level security;
revoke all on public.catalog_attribute_definitions from public, anon, authenticated;
grant select, insert on public.catalog_attribute_definitions to authenticated;
grant select on public.catalog_attribute_definitions to service_role;

create policy catalog_attribute_definitions_select on public.catalog_attribute_definitions
  for select to authenticated using (public.is_member(tenant_id));

create policy catalog_attribute_definitions_insert on public.catalog_attribute_definitions
  for insert to authenticated
  with check (public.has_role(tenant_id, array['owner', 'admin']::public.app_role[]));

create policy catalog_attribute_definitions_onboarding_workspace on public.catalog_attribute_definitions
  as restrictive for all to authenticated
  using (public.company_onboarding_allows_workspace(tenant_id))
  with check (public.company_onboarding_allows_workspace(tenant_id));

-- Match the existing catalog write gate while retaining allowed reads after expiry.
create trigger catalog_attribute_definitions_require_plan before insert
  on public.catalog_attribute_definitions for each row execute function public.require_active_plan();

-- Types/IDs are immutable so existing catalog values cannot be invalidated by configuration.
alter table public.catalog_items
  add column custom_attributes jsonb not null default '{}'::jsonb
  check (jsonb_typeof(custom_attributes) = 'object' and octet_length(custom_attributes::text) <= 65536);

create function app_private.guard_catalog_attributes() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  entry record;
  valid boolean;
begin
  if jsonb_typeof(new.custom_attributes) is distinct from 'object' then
    raise exception 'Los atributos del catálogo deben ser un objeto.' using errcode = '23514';
  end if;
  if new.custom_attributes = '{}'::jsonb then return new; end if;
  for entry in
    select field.key, field.value, definition.value_type
    from pg_catalog.jsonb_each(new.custom_attributes) as field
    left join public.catalog_attribute_definitions as definition
      on definition.tenant_id = new.tenant_id and definition.id::text = field.key
  loop
    valid := case entry.value_type
      when 'text' then pg_catalog.jsonb_typeof(entry.value) = 'string'
        and pg_catalog.char_length(entry.value #>> '{}') between 1 and 500
      when 'url' then pg_catalog.jsonb_typeof(entry.value) = 'string'
        and pg_catalog.char_length(entry.value #>> '{}') <= 2048
        and (entry.value #>> '{}') ~* '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$'
      when 'number' then case when pg_catalog.jsonb_typeof(entry.value) = 'number'
        then pg_catalog.abs((entry.value #>> '{}')::numeric) <= 1000000000000
        else false end
      when 'boolean' then pg_catalog.jsonb_typeof(entry.value) = 'boolean'
      when 'list' then case when pg_catalog.jsonb_typeof(entry.value) = 'array'
        then pg_catalog.jsonb_array_length(entry.value) between 1 and 30 and not exists (
          select 1 from pg_catalog.jsonb_array_elements(entry.value) as element(value)
          where pg_catalog.jsonb_typeof(element.value) <> 'string'
            or pg_catalog.char_length(element.value #>> '{}') not between 1 and 120
        ) else false end
      else false
    end;
    if valid is not true then
      raise exception 'Atributo desconocido o valor inválido.' using errcode = '23514';
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function app_private.guard_catalog_attributes() from public, anon, authenticated;
create trigger catalog_items_guard_attributes before insert or update of custom_attributes, tenant_id
  on public.catalog_items for each row execute function app_private.guard_catalog_attributes();

-- Writes go through the normal catalog RLS, not an administrative/service client.
-- The whole preview is applied or rejected together. An update carries the revision read in the preview.
create function public.apply_catalog_import(p_tenant_id uuid, p_rows jsonb) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  target record;
  existing_revision timestamptz;
  affected integer;
begin
  if not public.has_role(p_tenant_id, array['owner', 'admin', 'editor']::public.app_role[])
    or not public.company_onboarding_allows_workspace(p_tenant_id) then
    raise exception 'No tienes permiso para modificar este catálogo.' using errcode = '42501';
  end if;
  if pg_catalog.jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'La importación no es válida.' using errcode = '23514';
  end if;
  if pg_catalog.jsonb_array_length(p_rows) not between 1 and 5000
    or pg_catalog.octet_length(p_rows::text) > 8000000 then
    raise exception 'Divide el archivo en varias importaciones.' using errcode = '23514';
  end if;

  for target in select * from pg_catalog.jsonb_to_recordset(p_rows) as entry(
    id uuid, sku text, name text, kind text, category text, unit text, unit_price_cents bigint,
    custom_attributes jsonb, expected_revision timestamptz, is_update boolean
  )
  loop
    if target.id is null or target.is_update is null or target.name is null
      or pg_catalog.btrim(target.name) = '' or pg_catalog.char_length(target.category) > 120
      or pg_catalog.char_length(target.unit) > 24 or target.unit is null or target.unit = ''
      or target.unit_price_cents > 99999999999 then
      raise exception 'Hay datos de artículo no válidos.' using errcode = '23514';
    end if;
    if target.is_update then
      if target.expected_revision is null or target.sku is null or pg_catalog.btrim(target.sku) = '' then
        raise exception 'Revisa la referencia y vuelve a preparar la importación.' using errcode = '40001';
      end if;
      update public.catalog_items as item
      set name = target.name, kind = target.kind, category = target.category, unit = target.unit,
          unit_price_cents = target.unit_price_cents,
          custom_attributes = item.custom_attributes || coalesce(target.custom_attributes, '{}'::jsonb)
      where item.tenant_id = p_tenant_id and item.id = target.id and item.sku = target.sku
        and item.updated_at = target.expected_revision;
      get diagnostics affected = row_count;
      if affected <> 1 and not exists (
        select 1 from public.catalog_items as item
        where item.tenant_id = p_tenant_id and item.id = target.id and item.sku = target.sku
          and item.name = target.name and item.kind = target.kind and item.category = target.category
          and item.unit = target.unit and item.unit_price_cents is not distinct from target.unit_price_cents
          and item.custom_attributes @> coalesce(target.custom_attributes, '{}'::jsonb)
      ) then
        raise exception 'El catálogo cambió después de la vista previa. Revisa el archivo de nuevo.' using errcode = '40001';
      end if;
    else
      -- A retry with the same ID is harmless only if the previous create matches exactly.
      insert into public.catalog_items (id, tenant_id, sku, name, kind, category, unit,
          unit_price_cents, custom_attributes)
      values (target.id, p_tenant_id, coalesce(target.sku, ''), target.name, target.kind,
          target.category, target.unit, target.unit_price_cents, coalesce(target.custom_attributes, '{}'::jsonb))
      on conflict (id) do nothing;
      get diagnostics affected = row_count;
      if affected <> 1 then
        select item.updated_at into existing_revision
        from public.catalog_items as item
        where item.tenant_id = p_tenant_id and item.id = target.id and item.sku = target.sku
          and item.name = target.name and item.kind = target.kind and item.category = target.category
          and item.unit = target.unit and item.unit_price_cents is not distinct from target.unit_price_cents
          and item.custom_attributes = coalesce(target.custom_attributes, '{}'::jsonb);
        if existing_revision is null then
          raise exception 'El catálogo cambió después de la vista previa. Revisa el archivo de nuevo.' using errcode = '40001';
        end if;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.apply_catalog_import(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_catalog_import(uuid, jsonb) to authenticated;
