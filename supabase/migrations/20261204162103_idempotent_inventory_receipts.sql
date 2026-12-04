create table public.inventory_receipts (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  operation_id uuid not null,
  line_key text not null,
  catalog_item_id uuid not null,
  quantity numeric(12,3) not null check (quantity > 0),
  created_at timestamptz not null default now(),
  primary key (tenant_id, operation_id, line_key),
  foreign key (catalog_item_id, tenant_id) references public.catalog_items(id, tenant_id) on delete cascade
);
alter table public.inventory_receipts enable row level security;
revoke all on public.inventory_receipts from public, anon, authenticated;
grant all on public.inventory_receipts to service_role;

create function public.receive_inventory_item(
  p_tenant_id uuid,
  p_catalog_item_id uuid,
  p_quantity numeric,
  p_supplier_id uuid,
  p_operation_id uuid,
  p_line_key text
) returns void
language plpgsql security definer set search_path = '' as $$
declare item public.catalog_items%rowtype;
declare inserted_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Se requiere una sesión autenticada' using errcode = '42501';
  end if;
  if not public.has_role(p_tenant_id, array['owner','admin','editor']::public.app_role[]) then
    raise exception 'No tienes permiso para gestionar el stock' using errcode = '42501';
  end if;
  if not public.tenant_can_write(p_tenant_id) then
    raise exception 'Tu prueba ha terminado. Elige un plan para seguir editando.' using errcode = 'P0402';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 999999999.999 or p_quantity <> round(p_quantity, 3) or p_operation_id is null or p_line_key is null or char_length(p_line_key) > 100 then
    raise exception 'Cantidad o referencia de compra inválida' using errcode = '22023';
  end if;
  select * into item from public.catalog_items where id = p_catalog_item_id and tenant_id = p_tenant_id for update;
  if not found or item.kind <> 'material' then raise exception 'El material no existe' using errcode = '22023'; end if;
  if p_supplier_id is not null and not exists(select 1 from public.suppliers where id = p_supplier_id and tenant_id = p_tenant_id) then
    raise exception 'El proveedor no existe en esta empresa' using errcode = '22023';
  end if;
  insert into public.inventory_receipts(tenant_id, operation_id, line_key, catalog_item_id, quantity)
    values (p_tenant_id, p_operation_id, p_line_key, p_catalog_item_id, p_quantity)
    on conflict (tenant_id, operation_id, line_key) do nothing;
  get diagnostics inserted_rows = row_count;
  if inserted_rows = 0 then return; end if;
  insert into public.inventory_items(tenant_id, catalog_item_id, quantity, supplier_id)
    values (p_tenant_id, p_catalog_item_id, p_quantity, p_supplier_id)
    on conflict (catalog_item_id, tenant_id) do update
      set quantity = public.inventory_items.quantity + excluded.quantity,
          supplier_id = coalesce(excluded.supplier_id, public.inventory_items.supplier_id),
          version = public.inventory_items.version + 1;
end;
$$;
revoke all on function public.receive_inventory_item(uuid,uuid,numeric,uuid,uuid,text) from public, anon;
grant execute on function public.receive_inventory_item(uuid,uuid,numeric,uuid,uuid,text) to authenticated;
