-- Preserve references already stored, including historic blanks or duplicates.
-- All new references and corrections participate in the database uniqueness guard.
alter table public.catalog_items add column sku_legacy boolean not null default true;
alter table public.catalog_items alter column sku_legacy set default false;

create unique index catalog_items_tenant_sku_key
  on public.catalog_items (tenant_id, lower(btrim(sku, E' \t\n\r\f\013')))
  where not sku_legacy;

create index catalog_items_legacy_sku_lookup
  on public.catalog_items (tenant_id, lower(btrim(sku, E' \t\n\r\f\013')))
  where sku_legacy;

create function app_private.guard_catalog_reference() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  supplied text := pg_catalog.btrim(coalesce(new.sku, ''), E' \t\n\r\f\013');
  attempts integer := 0;
begin
  if tg_op = 'UPDATE' and new.sku is not distinct from old.sku then
    new.sku_legacy := old.sku_legacy;
    return new;
  end if;
  new.sku_legacy := false;

  if supplied = '' then
    if tg_op = 'UPDATE' then
      raise exception 'Introduce una referencia.'
        using errcode = '23514', constraint = 'catalog_items_sku_required';
    end if;
    -- Older clients and imports can omit the reference. This is not a renumbering.
    loop
      supplied := 'ML-' || pg_catalog.upper(
        pg_catalog.left(pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''), 16));
      exit when not exists (
        select 1 from public.catalog_items as item
        where item.tenant_id = new.tenant_id
          and pg_catalog.lower(pg_catalog.btrim(item.sku, E' \t\n\r\f\013')) = pg_catalog.lower(supplied)
      );
      attempts := attempts + 1;
      if attempts >= 8 then
        raise exception 'No se pudo generar una referencia. Vuelve a intentarlo.';
      end if;
    end loop;
  end if;

  if pg_catalog.char_length(supplied) > 80 then
    raise exception 'La referencia supera 80 caracteres.'
      using errcode = '23514', constraint = 'catalog_items_sku_length';
  end if;

  if exists (
    select 1 from public.catalog_items as item
    where item.tenant_id = new.tenant_id and item.sku_legacy
      and item.id <> new.id
      and pg_catalog.lower(pg_catalog.btrim(item.sku, E' \t\n\r\f\013')) = pg_catalog.lower(supplied)
  ) then
    raise exception 'Esta referencia ya está en uso en el catálogo.'
      using errcode = '23505', constraint = 'catalog_items_tenant_sku_key';
  end if;

  new.sku := supplied;
  return new;
end;
$$;

revoke all on function app_private.guard_catalog_reference() from public, anon, authenticated;

create trigger catalog_items_guard_reference
  before insert or update of sku, sku_legacy on public.catalog_items
  for each row execute function app_private.guard_catalog_reference();
