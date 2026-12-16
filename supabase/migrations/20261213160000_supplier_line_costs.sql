create table public.supplier_invoice_line_allocations (
  tenant_id uuid not null,
  invoice_id uuid not null,
  line_position integer not null check (line_position >= 0),
  allocation_id uuid not null references public.ledger_expense_allocations(id),
  primary key(invoice_id,line_position,allocation_id),
  foreign key(invoice_id,tenant_id) references public.supplier_invoices(id,tenant_id)
);
alter table public.supplier_invoice_line_allocations enable row level security;
revoke all on public.supplier_invoice_line_allocations from public,anon,authenticated;
grant select on public.supplier_invoice_line_allocations to authenticated;
create policy supplier_line_allocations_read on public.supplier_invoice_line_allocations for select to authenticated
  using(public.has_role(tenant_id,array['owner','admin']::public.app_role[]));

create function public.supplier_invoice_line_costs(p_tenant uuid,p_invoice uuid)
returns table(position integer,description text,catalog_id uuid,quantity numeric,unit text,cost_cents bigint,allocated boolean)
language sql stable security invoker set search_path = '' as $$
  with document as (
    select i.details,i.fiscal from public.supplier_invoices i where i.tenant_id = p_tenant and i.id = p_invoice
      and i.status = 'registered' and i.document_type <> 'replacement'
  ), groups as (
    select tax->>'regime' regime,(tax->>'rate')::numeric rate,sum((tax->>'baseCents')::bigint) base,
      sum((tax->>'vatCents')::bigint - (tax->>'deductibleCents')::bigint + (tax->>'surchargeCents')::bigint) extra
    from document d cross join lateral jsonb_array_elements(d.fiscal->'adjustmentRows') tax group by 1,2
  ), lines as (
    select (l.ordinality - 1)::integer position,l.line,l.line->>'regime' regime,(l.line->>'rate')::numeric rate,
      (l.line->>'baseCents')::bigint base
    from document d cross join lateral jsonb_array_elements(d.details->'lines') with ordinality l(line,ordinality)
  ), cumulative as (
    select l.*,sum(l.base) over(partition by regime,rate order by position) running from lines l
  )
  select l.position,l.line->>'description',(l.line->>'catalogId')::uuid,(l.line->>'quantity')::numeric,l.line->>'unit',
    (l.base + coalesce(round(g.extra * l.running / nullif(g.base,0)) -
      round(g.extra * (l.running - l.base) / nullif(g.base,0)),0))::bigint,
    exists(select 1 from public.supplier_invoice_line_allocations a where a.tenant_id = p_tenant
      and a.invoice_id = p_invoice and a.line_position = l.position and not exists(
        select 1 from public.ledger_expense_allocations r where r.tenant_id = p_tenant and r.reversal_of = a.allocation_id
      ))
  from cumulative l join groups g using(regime,rate) order by l.position;
$$;

create function public.allocate_supplier_invoice_lines(p_tenant uuid,p_invoice uuid,p_positions integer[],
  p_work uuid,p_contract uuid,p_cost uuid,p_operation uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  invoice public.supplier_invoices%rowtype;
  prior public.ledger_expense_allocations%rowtype;
  selected integer[];
  found_positions integer[];
  cost bigint;
  allocation uuid;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  selected := array(select distinct unnest(p_positions) order by 1);
  if not coalesce(cardinality(selected) between 1 and 160,false) or p_operation is null then
    raise exception 'Selecciona líneas de la factura' using errcode = '22023';
  end if;
  select * into invoice from public.supplier_invoices where id = p_invoice and tenant_id = p_tenant and status = 'registered';
  if not found or invoice.fiscal is null then raise exception 'Factura fiscal no encontrada' using errcode = 'P0002'; end if;
  perform 1 from public.ledger_entries where id = invoice.ledger_entry_id and tenant_id = p_tenant for update;
  select * into prior from public.ledger_expense_allocations where operation_id = p_operation;
  if found then
    if prior.tenant_id <> p_tenant or prior.ledger_entry_id <> invoice.ledger_entry_id
      or prior.work_order_id is distinct from p_work or prior.contract_id is distinct from p_contract
      or coalesce(prior.work_cost_entry_id,prior.contract_cost_entry_id) is distinct from p_cost
      or selected is distinct from array(select line_position from public.supplier_invoice_line_allocations
        where allocation_id = prior.id and tenant_id = p_tenant order by line_position)
    then raise exception 'Clave de operación reutilizada con datos distintos' using errcode = '23505'; end if;
    return prior.id;
  end if;
  select array_agg(position order by position),sum(abs(cost_cents))::bigint into found_positions,cost
    from public.supplier_invoice_line_costs(p_tenant,p_invoice)
    where position = any(selected) and not allocated and sign(cost_cents) = sign((invoice.fiscal->>'economicCents')::bigint);
  if selected is distinct from found_positions or coalesce(cost,0) <= 0 then
    raise exception 'Las líneas están imputadas o su signo no coincide con el coste de la factura' using errcode = '22023';
  end if;
  allocation := public.allocate_ledger_expense(p_tenant,invoice.ledger_entry_id,p_work,p_contract,cost,
    case when p_work is not null then p_cost end,case when p_contract is not null then p_cost end,p_operation);
  insert into public.supplier_invoice_line_allocations
    select p_tenant,p_invoice,unnest(selected),allocation;
  return allocation;
end;
$$;
revoke all on function public.supplier_invoice_line_costs(uuid,uuid),
  public.allocate_supplier_invoice_lines(uuid,uuid,integer[],uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.supplier_invoice_line_costs(uuid,uuid),
  public.allocate_supplier_invoice_lines(uuid,uuid,integer[],uuid,uuid,uuid,uuid) to authenticated;

create table public.supplier_stock_consumptions (
  id uuid primary key,
  tenant_id uuid not null,
  invoice_id uuid not null,
  line_position integer not null,
  catalog_id uuid not null,
  quantity numeric(12,3) not null check (quantity > 0),
  estimate_id uuid,
  work_order_id uuid,
  contract_id uuid,
  cost_id uuid not null,
  cost_cents bigint not null check (cost_cents > 0),
  incurred_on date not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  foreign key(invoice_id,tenant_id) references public.supplier_invoices(id,tenant_id),
  foreign key(catalog_id,tenant_id) references public.catalog_items(id,tenant_id),
  foreign key(estimate_id,tenant_id) references public.estimates(id,tenant_id),
  foreign key(work_order_id,tenant_id) references public.work_orders(id,tenant_id),
  foreign key(contract_id,tenant_id) references public.service_contracts(id,tenant_id),
  check ((work_order_id is null) <> (contract_id is null))
);
create index supplier_stock_consumptions_line on public.supplier_stock_consumptions(tenant_id,invoice_id,line_position);
create index supplier_stock_consumptions_estimate on public.supplier_stock_consumptions(tenant_id,estimate_id,catalog_id);
alter table public.supplier_stock_consumptions enable row level security;
revoke all on public.supplier_stock_consumptions from public,anon,authenticated;
grant select on public.supplier_stock_consumptions to authenticated;
create policy supplier_stock_consumptions_read on public.supplier_stock_consumptions for select to authenticated
  using(public.has_role(tenant_id,array['owner','admin']::public.app_role[]));

create function public.consume_supplier_invoice_stock(p_tenant uuid,p_invoice uuid,p_line integer,p_quantity numeric,
  p_work uuid,p_contract uuid,p_date date,p_operation uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i public.supplier_invoices%rowtype;
  prior public.supplier_stock_consumptions%rowtype;
  line record;
  origin uuid;
  cost_key uuid;
  reserved numeric;
  consumed numeric;
  used numeric;
  cost bigint;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  if not public.can_use_procurement(p_tenant) or not coalesce(p_quantity > 0 and p_quantity = round(p_quantity,3)
    and p_quantity <= 999999999.999 and p_date is not null and p_operation is not null
    and ((p_work is null) <> (p_contract is null)),false) then
    raise exception 'Revisa la cantidad, el destino y el acceso a compras' using errcode = '22023';
  end if;
  select * into i from public.supplier_invoices where id = p_invoice and tenant_id = p_tenant and status = 'registered' for update;
  if not found then raise exception 'Factura no encontrada' using errcode = 'P0002'; end if;
  select * into prior from public.supplier_stock_consumptions where id = p_operation;
  if found then
    if row(prior.tenant_id,prior.invoice_id,prior.line_position,prior.quantity,prior.work_order_id,prior.contract_id,prior.incurred_on)
      is distinct from row(p_tenant,p_invoice,p_line,p_quantity,p_work,p_contract,p_date)
    then raise exception 'Clave de consumo reutilizada con datos distintos' using errcode = '23505'; end if;
    return prior.cost_id;
  end if;
  select * into line from public.supplier_invoice_line_costs(p_tenant,p_invoice) where position = p_line;
  if not found or line.cost_cents <= 0 or not exists(select 1 from public.inventory_receipts r
    where r.tenant_id = p_tenant and r.operation_id = p_invoice and r.line_key = 'supplier-invoice:' || p_line
      and r.catalog_item_id = line.catalog_id
  ) then raise exception 'El material aún no se ha recibido en almacén' using errcode = '22023'; end if;
  if p_work is not null then
    select origin_estimate_id into origin from public.work_orders where id = p_work and tenant_id = p_tenant;
  else
    select origin_estimate_id into origin from public.service_contracts where id = p_contract and tenant_id = p_tenant;
  end if;
  if not found then raise exception 'Destino de consumo no encontrado' using errcode = 'P0002'; end if;
  perform 1 from public.catalog_items where id = line.catalog_id and tenant_id = p_tenant and unit = line.unit for update;
  if not found then raise exception 'La unidad del catálogo ha cambiado' using errcode = '22023'; end if;
  select coalesce(sum(quantity),0) into used from public.supplier_stock_consumptions
    where tenant_id = p_tenant and invoice_id = p_invoice and line_position = p_line;
  if used + p_quantity > line.quantity then raise exception 'Se supera la cantidad recibida de la línea' using errcode = '22023'; end if;
  select coalesce(sum(a.deducted_quantity),0) into reserved from public.inventory_allocations a
    where a.tenant_id = p_tenant and a.estimate_id = origin and a.catalog_item_id = line.catalog_id and a.unit = line.unit;
  select coalesce(sum(c.quantity),0) into consumed from public.supplier_stock_consumptions c
    where c.tenant_id = p_tenant and c.estimate_id = origin and c.catalog_id = line.catalog_id;
  if reserved > 0 and p_quantity > reserved - consumed then
    raise exception 'El consumo supera la cantidad que se reservó al aceptar el presupuesto' using errcode = '22023';
  elsif reserved = 0 then
    update public.inventory_items set quantity = quantity - p_quantity,version = version + 1
      where tenant_id = p_tenant and catalog_item_id = line.catalog_id and quantity >= p_quantity;
    if not found then raise exception 'No hay stock suficiente' using errcode = '22023'; end if;
  end if;
  cost := round(line.cost_cents * (used + p_quantity) / line.quantity) - round(line.cost_cents * used / line.quantity);
  if cost <= 0 then raise exception 'El consumo seleccionado no alcanza un céntimo de coste' using errcode = '22023'; end if;
  if p_work is not null then
    cost_key := public.record_work_cost(p_tenant,p_work,null,'material',line.description || ' · ' || p_quantity || ' ' || line.unit,
      1,'consumo',cost,p_date,i.supplier_name,p_operation);
  else
    cost_key := public.record_contract_cost(p_tenant,p_contract,null,'material',line.description || ' · ' || p_quantity || ' ' || line.unit,
      1,'consumo',cost,p_date,i.supplier_name,p_operation);
  end if;
  insert into public.supplier_stock_consumptions(id,tenant_id,invoice_id,line_position,catalog_id,
    quantity,estimate_id,work_order_id,contract_id,cost_id,cost_cents,incurred_on,created_by)
  values(p_operation,p_tenant,p_invoice,p_line,line.catalog_id,p_quantity,origin,p_work,p_contract,cost_key,cost,p_date,(select auth.uid()));
  return cost_key;
end;
$$;
revoke all on function public.consume_supplier_invoice_stock(uuid,uuid,integer,numeric,uuid,uuid,date,uuid) from public,anon,authenticated;
grant execute on function public.consume_supplier_invoice_stock(uuid,uuid,integer,numeric,uuid,uuid,date,uuid) to authenticated;
