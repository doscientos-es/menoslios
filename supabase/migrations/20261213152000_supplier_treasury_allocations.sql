create table public.supplier_balance_movements (
  id uuid primary key,
  tenant_id uuid not null,
  supplier_id uuid not null,
  kind text not null check (kind in ('advance','apply_advance','compensate','refund','reverse')),
  effective_on date not null,
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  advance_id uuid,
  credit_id uuid,
  reversal_of uuid unique,
  due_id uuid,
  method text check (method in ('transfer','cash','card','other')),
  reference text not null default '' check (char_length(reference) <= 500),
  created_at timestamptz not null default now(),
  created_by uuid not null,
  unique (id,tenant_id),
  foreign key(supplier_id,tenant_id) references public.suppliers(id,tenant_id),
  foreign key(advance_id,tenant_id) references public.supplier_balance_movements(id,tenant_id),
  foreign key(reversal_of,tenant_id) references public.supplier_balance_movements(id,tenant_id),
  foreign key(credit_id,tenant_id) references public.supplier_invoices(id,tenant_id),
  foreign key(due_id,tenant_id) references public.supplier_invoice_due_dates(id,tenant_id)
);
create index supplier_balance_movements_supplier on public.supplier_balance_movements(tenant_id,supplier_id,effective_on desc,id);
create index supplier_balance_movements_due on public.supplier_balance_movements(due_id,tenant_id);
create index supplier_balance_movements_credit on public.supplier_balance_movements(credit_id,tenant_id);
create index supplier_balance_movements_advance on public.supplier_balance_movements(advance_id,tenant_id);
alter table public.supplier_balance_movements enable row level security;
revoke all on public.supplier_balance_movements from public, anon, authenticated;
grant select on public.supplier_balance_movements to authenticated;
create policy supplier_balance_movements_read on public.supplier_balance_movements for select to authenticated
using (public.has_role(tenant_id,array['owner','admin']::public.app_role[]));

create view public.active_supplier_balance_movements with (security_invoker = true) as
select m.* from public.supplier_balance_movements m where m.kind <> 'reverse'
  and not exists (select 1 from public.supplier_balance_movements r where r.tenant_id = m.tenant_id and r.reversal_of = m.id);
revoke all on public.active_supplier_balance_movements from public, anon, authenticated;
grant select on public.active_supplier_balance_movements to authenticated;

create or replace view public.supplier_due_balances with (security_invoker = true) as
select d.*, d.amount_cents - coalesce((
  select sum(a.amount_cents)::bigint from public.supplier_payment_applications a
  where a.due_id = d.id and a.tenant_id = d.tenant_id
    and not exists (select 1 from public.supplier_payment_reversals r where r.payment_id = a.payment_id)
),0) - coalesce((
  select sum(m.amount_cents)::bigint from public.active_supplier_balance_movements m
  where m.tenant_id = d.tenant_id and m.due_id = d.id
),0) as pending_cents
from public.supplier_invoice_due_dates d;

create view public.supplier_credits_available with (security_invoker = true) as
select m.id,m.tenant_id,m.supplier_id,m.effective_on as source_date,m.reference as label,'advance'::text as source,
  m.amount_cents - coalesce((select sum(a.amount_cents)::bigint from public.active_supplier_balance_movements a
    where a.advance_id = m.id and a.tenant_id = m.tenant_id),0) as available_cents
from public.active_supplier_balance_movements m where m.kind = 'advance'
union all
select i.id,i.tenant_id,i.supplier_id,i.issue_date,i.number,'credit',
  -i.total_cents - coalesce((select sum(a.amount_cents)::bigint from public.active_supplier_balance_movements a
    where a.credit_id = i.id and a.tenant_id = i.tenant_id),0)
from public.supplier_invoices i where i.status = 'registered' and i.total_cents < 0;
revoke all on public.supplier_credits_available from public, anon, authenticated;
grant select on public.supplier_credits_available to authenticated;

create function public.record_supplier_balance_movement(p_tenant uuid,p_id uuid,p_supplier uuid,p_input jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  movement text := p_input->>'kind';
  amount bigint := (p_input->>'amountCents')::bigint;
  effective date := (p_input->>'date')::date;
  source_advance uuid := (p_input->>'advanceId')::uuid;
  source_credit uuid := (p_input->>'creditId')::uuid;
  reverse_key uuid := (p_input->>'reversalOf')::uuid;
  due_key uuid := (p_input->>'dueId')::uuid;
  method text := p_input->>'method';
  reference text := coalesce(btrim(p_input->>'reference'),'');
  prior public.supplier_balance_movements%rowtype;
  source_available bigint;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  perform 1 from public.suppliers where id = p_supplier and tenant_id = p_tenant for update;
  if not found then raise exception 'Proveedor no encontrado' using errcode = 'P0002'; end if;
  if not coalesce(p_id is not null and effective >= date '1900-01-01' and length(reference) <= 500
    and (movement = 'reverse' or amount between 1 and 99999999999)
    and (movement not in ('advance','refund') or method in ('transfer','cash','card','other'))
    and (movement in ('advance','refund') or method is null)
    and (case movement
      when 'advance' then due_key is null and source_advance is null and source_credit is null and reverse_key is null
      when 'apply_advance' then due_key is not null and source_advance is not null and source_credit is null and reverse_key is null
      when 'compensate' then due_key is not null and source_advance is null and source_credit is not null and reverse_key is null
      when 'refund' then due_key is null and ((source_advance is null) <> (source_credit is null)) and reverse_key is null
      when 'reverse' then due_key is null and source_advance is null and source_credit is null and reverse_key is not null and reference <> ''
      else false end),false) then raise exception 'Movimiento de proveedor inválido' using errcode = '22023'; end if;
  if movement = 'reverse' then
    select m.amount_cents into amount from public.supplier_balance_movements m where m.id = reverse_key
      and m.tenant_id = p_tenant and m.supplier_id = p_supplier and m.kind <> 'reverse';
    if not found then raise exception 'Movimiento no encontrado' using errcode = 'P0002'; end if;
  end if;
  select * into prior from public.supplier_balance_movements where id = p_id;
  if found then
    if row(prior.tenant_id,prior.supplier_id,prior.kind,prior.effective_on,prior.amount_cents,prior.advance_id,
      prior.credit_id,prior.reversal_of,prior.due_id,prior.method,prior.reference) is distinct from
      row(p_tenant,p_supplier,movement,effective,amount,source_advance,source_credit,reverse_key,due_key,method,reference)
    then raise exception 'Clave de operación reutilizada con datos distintos' using errcode = '23505'; end if;
    return prior.id;
  end if;
  if movement = 'reverse' and exists (
    select 1 from public.active_supplier_balance_movements where tenant_id = p_tenant and advance_id = reverse_key
  ) then raise exception 'Anula primero las aplicaciones o devoluciones del anticipo' using errcode = '22023'; end if;
  if coalesce(source_advance,source_credit) is not null then
    select c.available_cents into source_available from public.supplier_credits_available c
      where c.id = coalesce(source_advance,source_credit) and c.tenant_id = p_tenant and c.supplier_id = p_supplier
        and c.source = case when source_advance is null then 'credit' else 'advance' end
        and c.source_date <= effective;
    if not found or amount > source_available then
      raise exception 'El movimiento supera el saldo disponible del proveedor' using errcode = '22023';
    end if;
  end if;
  if due_key is not null and not exists (
    select 1 from public.supplier_due_balances d join public.supplier_invoices i on i.id = d.invoice_id and i.tenant_id = d.tenant_id
    where d.id = due_key and d.tenant_id = p_tenant and i.supplier_id = p_supplier and d.pending_cents >= amount
  ) then raise exception 'El vencimiento no tiene saldo suficiente para este proveedor' using errcode = '22023'; end if;
  insert into public.supplier_balance_movements(id,tenant_id,supplier_id,kind,effective_on,amount_cents,
    advance_id,credit_id,reversal_of,due_id,method,reference,created_by)
  values(p_id,p_tenant,p_supplier,movement,effective,amount,source_advance,source_credit,reverse_key,due_key,
    method,reference,(select auth.uid()));
  return p_id;
end;
$$;
revoke all on function public.record_supplier_balance_movement(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.record_supplier_balance_movement(uuid,uuid,uuid,jsonb) to authenticated;

drop view public.supplier_invoice_list;
create view public.supplier_invoice_list with (security_invoker = true) as
select i.*, d.pending_cents, d.next_due_date,
  case when i.total_cents < 0 then (
    select c.available_cents from public.supplier_credits_available c
    where c.id = i.id and c.tenant_id = i.tenant_id and c.source = 'credit'
  ) end as credit_cents
from public.supplier_invoices i
left join lateral (
  select coalesce(sum(b.pending_cents), 0)::bigint as pending_cents,
    min(b.due_date) filter (where b.pending_cents > 0) as next_due_date
  from public.supplier_due_balances b where b.invoice_id = i.id and b.tenant_id = i.tenant_id
) d on i.status = 'registered';
revoke all on public.supplier_invoice_list from public, anon, authenticated;
grant select on public.supplier_invoice_list to authenticated;

-- The existing allocation ledger accepts either sign for a source adjustment.
-- Its reversal must mirror both signs; the public allocator sets the sign from
-- the protected supplier projection, while keeping legacy gross cents unchanged.
alter table public.ledger_expense_allocations drop constraint expense_allocation_sign;
alter table public.ledger_expense_allocations add constraint expense_allocation_sign check (sign(gross_cents) = sign(net_cents));

create or replace function public.allocate_ledger_expense(
  p_tenant_id uuid, p_ledger_entry_id uuid, p_work_order_id uuid,
  p_contract_id uuid, p_gross_cents bigint, p_work_cost_entry_id uuid,
  p_contract_cost_entry_id uuid, p_operation_id uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  expense public.ledger_entries%rowtype;
  prior public.ledger_expense_allocations%rowtype;
  cost_cents bigint;
  allocated_cents bigint;
  allocated_net_cents bigint;
  total_net_cents bigint;
  line_net_cents bigint;
  allocation_id uuid;
  movement_sign integer := 1;
  capacity bigint;
begin
  if (select auth.uid()) is null or not public.has_role(
    p_tenant_id, array['owner', 'admin']::public.app_role[]
  ) then raise exception 'Sin permiso para imputar gastos' using errcode = '42501'; end if;
  if p_operation_id is null or p_ledger_entry_id is null or p_gross_cents is null
     or p_gross_cents <= 0 or ((p_work_order_id is not null) = (p_contract_id is not null))
     or (p_work_order_id is null and p_work_cost_entry_id is not null)
     or (p_contract_id is null and p_contract_cost_entry_id is not null) then
    raise exception 'Imputación inválida' using errcode = '22023';
  end if;
  select * into expense from public.ledger_entries
  where id = p_ledger_entry_id and tenant_id = p_tenant_id for update;
  if not found or expense.kind <> 'expense' then
    raise exception 'Gasto no encontrado' using errcode = 'P0002';
  end if;
  capacity := expense.amount_cents;
  if expense.supplier_fiscal is not null then
    total_net_cents := abs((expense.supplier_fiscal->>'economicCents')::bigint);
    movement_sign := sign((expense.supplier_fiscal->>'economicCents')::bigint)::integer;
    capacity := total_net_cents;
  end if;
  select * into prior from public.ledger_expense_allocations where operation_id = p_operation_id;
  if found then
    if prior.tenant_id <> p_tenant_id or prior.ledger_entry_id <> p_ledger_entry_id
       or prior.work_order_id is distinct from p_work_order_id
       or prior.contract_id is distinct from p_contract_id
       or prior.gross_cents <> p_gross_cents * movement_sign
       or prior.work_cost_entry_id is distinct from p_work_cost_entry_id
       or prior.contract_cost_entry_id is distinct from p_contract_cost_entry_id
       or prior.reversal_of is not null then
      raise exception 'Clave de operación reutilizada' using errcode = '23505';
    end if;
    return prior.id;
  end if;
  if not public.tenant_can_write(p_tenant_id) then
    raise exception 'La empresa no puede imputar gastos' using errcode = 'P0402';
  end if;
  if p_work_order_id is not null and not exists (
    select 1 from public.work_orders where id = p_work_order_id and tenant_id = p_tenant_id
  ) then raise exception 'Trabajo no encontrado' using errcode = 'P0002'; end if;
  if p_contract_id is not null and not exists (
    select 1 from public.service_contracts where id = p_contract_id and tenant_id = p_tenant_id
  ) then raise exception 'Contrato no encontrado' using errcode = 'P0002'; end if;
  select coalesce(sum(gross_cents), 0)::bigint, coalesce(sum(net_cents), 0)::bigint
  into allocated_cents, allocated_net_cents from public.ledger_expense_allocations
  where ledger_entry_id = p_ledger_entry_id;
  if movement_sign = 0 or p_gross_cents > capacity - abs(allocated_cents) then
    raise exception 'La imputación supera el saldo del gasto' using errcode = '22003';
  end if;
  if expense.supplier_fiscal is not null then
    line_net_cents := p_gross_cents * movement_sign;
  elsif expense.vat_breakdown is null then
    total_net_cents := round(expense.amount_cents * 100 / (100 + expense.vat_rate))::bigint;
    line_net_cents := least(round(p_gross_cents * 100 / (100 + expense.vat_rate))::bigint,
      total_net_cents - allocated_net_cents);
  else
    select sum((line->>'baseCents')::bigint) into total_net_cents
    from jsonb_array_elements(expense.vat_breakdown) line;
    if p_gross_cents = expense.amount_cents - allocated_cents then
      line_net_cents := total_net_cents - allocated_net_cents;
    else
      line_net_cents := least(round(p_gross_cents::numeric * total_net_cents / expense.amount_cents)::bigint,
        total_net_cents - allocated_net_cents);
    end if;
  end if;
  if line_net_cents = 0 or sign(line_net_cents) <> movement_sign then
    raise exception 'El importe neto debe ser positivo' using errcode = '22023';
  end if;
  if p_work_cost_entry_id is not null then
    select signed_total_cost_cents into cost_cents from public.work_cost_entries
    where id = p_work_cost_entry_id and tenant_id = p_tenant_id
      and work_order_id = p_work_order_id and reversal_of is null for update;
    if not found or cost_cents <> line_net_cents or exists (
      select 1 from public.work_cost_entries where reversal_of = p_work_cost_entry_id
    ) or exists (
      select 1 from public.ledger_expense_allocations a
      where a.work_cost_entry_id = p_work_cost_entry_id and a.reversal_of is null
        and not exists (select 1 from public.ledger_expense_allocations r where r.reversal_of = a.id)
    ) then raise exception 'Coste operativo incompatible o ya vinculado' using errcode = '22023'; end if;
  end if;
  if p_contract_cost_entry_id is not null then
    select signed_total_cost_cents into cost_cents from public.contract_cost_entries
    where id = p_contract_cost_entry_id and tenant_id = p_tenant_id
      and contract_id = p_contract_id and reversal_of is null for update;
    if not found or cost_cents <> line_net_cents or exists (
      select 1 from public.contract_cost_entries where reversal_of = p_contract_cost_entry_id
    ) or exists (
      select 1 from public.ledger_expense_allocations a
      where a.contract_cost_entry_id = p_contract_cost_entry_id and a.reversal_of is null
        and not exists (select 1 from public.ledger_expense_allocations r where r.reversal_of = a.id)
    ) then raise exception 'Coste operativo incompatible o ya vinculado' using errcode = '22023'; end if;
  end if;
  insert into public.ledger_expense_allocations (
    tenant_id, ledger_entry_id, work_order_id, contract_id, work_cost_entry_id,
    contract_cost_entry_id, gross_cents, net_cents, operation_id
  ) values (
    p_tenant_id, p_ledger_entry_id, p_work_order_id, p_contract_id,
    p_work_cost_entry_id, p_contract_cost_entry_id, p_gross_cents * movement_sign, line_net_cents, p_operation_id
  ) returning id into allocation_id;
  return allocation_id;
end;
$$;

create function public.receive_supplier_invoice_stock(p_tenant uuid,p_invoice uuid,p_positions integer[])
returns void language plpgsql security definer set search_path = '' as $$
declare i public.supplier_invoices%rowtype; line record;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  if not public.can_use_procurement(p_tenant) then
    raise exception 'Compras e inventario no está activado en esta empresa' using errcode = '42501';
  end if;
  select * into i from public.supplier_invoices where id = p_invoice and tenant_id = p_tenant
    and status = 'registered' and document_type in ('ordinary','simplified') for update;
  if not found or not coalesce(cardinality(p_positions) between 1 and 160,false) then
    raise exception 'Selecciona líneas de material de una factura registrada' using errcode = '22023';
  end if;
  if exists (select 1 from public.ledger_entries where id = i.ledger_entry_id and estimate_id is not null) or exists (
    select 1 from public.ledger_expense_allocations a where a.ledger_entry_id = i.ledger_entry_id
      and a.reversal_of is null and not exists (select 1 from public.ledger_expense_allocations r where r.reversal_of = a.id)
  ) then raise exception 'Una compra imputada directamente no puede entrar en almacén' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_positions) position
    where i.details->'lines'->position is null or nullif(i.details->'lines'->position->>'catalogId','') is null
  ) then raise exception 'Las líneas deben estar vinculadas a materiales del catálogo' using errcode = '22023'; end if;
  for line in select distinct position,(i.details->'lines'->position->>'catalogId')::uuid catalog_id,
      (i.details->'lines'->position->>'quantity')::numeric quantity,i.details->'lines'->position->>'unit' unit
    from unnest(p_positions) position order by catalog_id,position
  loop
    if not exists (select 1 from public.catalog_items where id = line.catalog_id and tenant_id = p_tenant and unit = line.unit) then
      raise exception 'La unidad comprada debe coincidir con la unidad del material' using errcode = '22023';
    end if;
    perform public.receive_inventory_item(p_tenant,line.catalog_id,line.quantity,i.supplier_id,p_invoice,'supplier-invoice:' || line.position);
  end loop;
end;
$$;
revoke all on function public.receive_supplier_invoice_stock(uuid,uuid,integer[]) from public, anon, authenticated;
grant execute on function public.receive_supplier_invoice_stock(uuid,uuid,integer[]) to authenticated;

-- Preserve one recognition path into job profitability after a receipt into stock.
create function public.guard_supplier_inventory_allocation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare supplier_invoice_id uuid;
begin
  if new.reversal_of is not null then return new; end if;
  select id into supplier_invoice_id from public.supplier_invoices where tenant_id = new.tenant_id
    and ledger_entry_id = new.ledger_entry_id for update;
  if found and exists (select 1 from public.inventory_receipts r where r.tenant_id = new.tenant_id
    and r.operation_id = supplier_invoice_id and r.line_key like 'supplier-invoice:%')
  then raise exception 'La compra fue incorporada a almacén. Su coste se asigna al consumir el material.' using errcode = '22023'; end if;
  return new;
end;
$$;
revoke all on function public.guard_supplier_inventory_allocation() from public, anon, authenticated;
create trigger supplier_inventory_allocation before insert on public.ledger_expense_allocations
  for each row execute function public.guard_supplier_inventory_allocation();
