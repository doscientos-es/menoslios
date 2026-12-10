-- Create a complete table-format draft in one transaction. All table access is
-- performed as the caller, so existing tenant RLS and published-document guards apply.
create function public.mcp_create_estimate_draft(
  p_tenant uuid, p_id uuid, p_client uuid, p_title text, p_valid_until date,
  p_vat numeric, p_lines jsonb
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  item jsonb;
  pos integer := 0;
  deposit numeric;
  middle numeric;
  design jsonb;
  existing_tenant uuid;
begin
  if public.has_role(p_tenant, array['owner','admin']::public.app_role[]) is not true
     or public.ai_my_access(p_tenant) is not true then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_id is null or p_client is null or p_valid_until is null
     or p_title is null or length(btrim(p_title)) not between 1 and 200
     or p_vat is null or p_vat < 0 or p_vat > 100
     or jsonb_typeof(p_lines) is distinct from 'array'
     or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'Invalid estimate';
  end if;
  select tenant_id into existing_tenant from public.estimates where id = p_id;
  if found then
    if existing_tenant <> p_tenant or not exists (
      select 1 from public.estimates where id = p_id and tenant_id = p_tenant
        and client_id = p_client and title = btrim(p_title) and status = 'draft'
        and valid_until = p_valid_until and vat_rate = p_vat
    ) or (select coalesce(jsonb_agg(jsonb_build_object(
        'description', description, 'kind', kind, 'unit', unit, 'quantity', quantity,
        'unitPriceCents', unit_price_cents) order by position), '[]'::jsonb)
      from public.estimate_lines where tenant_id = p_tenant and estimate_id = p_id) <> p_lines then
      raise exception 'Operation ID already used';
    end if;
    return p_id;
  end if;
  if not exists (select 1 from public.clients where tenant_id = p_tenant and id = p_client and archived_at is null) then
    raise exception 'Client unavailable';
  end if;
  for item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(item) <> 'object' or length(btrim(coalesce(item->>'description',''))) not between 1 and 200
      or coalesce(item->>'kind','') not in ('material','labor','other')
      or length(btrim(coalesce(item->>'unit',''))) not between 1 and 24
      or coalesce((item->>'quantity')::numeric, 0) <= 0 or (item->>'quantity')::numeric > 999999999.999
      or coalesce((item->>'unitPriceCents')::numeric, -1) < 0 or (item->>'unitPriceCents')::numeric > 99999999999
      or trunc((item->>'unitPriceCents')::numeric) <> (item->>'unitPriceCents')::numeric then
      raise exception 'Invalid estimate line';
    end if;
  end loop;
  select default_deposit_percent, default_estimate_design into deposit, design from public.tenants where id = p_tenant;
  if not found then raise exception 'Company unavailable'; end if;
  insert into public.estimates (id, tenant_id, client_id, title, status, valid_until, vat_rate,
    document_format, document_sections, document_design, clauses, conversion_destination, contract_billing_frequency, automatic_contract)
  values (p_id, p_tenant, p_client, btrim(p_title), 'draft', p_valid_until, p_vat,
    'table', '[]'::jsonb, design, 'Los cambios sobre lo presupuestado se facturan aparte. Los plazos dependen de la disponibilidad de materiales.', 'work', 'once', false);
  for item in select value from jsonb_array_elements(p_lines) loop
    insert into public.estimate_lines (tenant_id, estimate_id, position, description, kind, unit, quantity, unit_price_cents)
    values (p_tenant, p_id, pos, btrim(item->>'description'), item->>'kind', btrim(item->>'unit'),
      (item->>'quantity')::numeric, (item->>'unitPriceCents')::bigint);
    pos := pos + 1;
  end loop;
  middle := round((100 - deposit) / 2);
  insert into public.estimate_milestones (tenant_id, estimate_id, position, label, percent, invoice_on_acceptance)
  values (p_tenant, p_id, 0, 'Señal a la aceptación', deposit, true),
    (p_tenant, p_id, 1, 'Mitad de obra', middle, false),
    (p_tenant, p_id, 2, 'Entrega final', 100 - deposit - middle, false);
  return p_id;
end;
$$;
revoke all on function public.mcp_create_estimate_draft(uuid,uuid,uuid,text,date,numeric,jsonb) from public, anon;
grant execute on function public.mcp_create_estimate_draft(uuid,uuid,uuid,text,date,numeric,jsonb) to authenticated;

-- Lock the parent while editing a line so publication and edits cannot race.
create function public.mcp_update_estimate_line(
  p_tenant uuid, p_estimate uuid, p_line uuid, p_changes jsonb
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare current_status text; changed uuid;
begin
  if public.has_role(p_tenant, array['owner','admin']::public.app_role[]) is not true
     or public.ai_my_access(p_tenant) is not true then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'object' or p_changes = '{}'::jsonb
    or p_changes - array['description','unit','quantity','unitPriceCents'] <> '{}'::jsonb
    or (p_changes ? 'description' and length(btrim(coalesce(p_changes->>'description',''))) not between 1 and 200)
    or (p_changes ? 'unit' and length(btrim(coalesce(p_changes->>'unit',''))) not between 1 and 24)
    or (p_changes ? 'quantity' and (coalesce((p_changes->>'quantity')::numeric,0) <= 0 or (p_changes->>'quantity')::numeric > 999999999.999))
    or (p_changes ? 'unitPriceCents' and (coalesce((p_changes->>'unitPriceCents')::numeric,-1) < 0 or (p_changes->>'unitPriceCents')::numeric > 99999999999 or trunc((p_changes->>'unitPriceCents')::numeric) <> (p_changes->>'unitPriceCents')::numeric)) then
    raise exception 'Invalid line changes';
  end if;
  select status into current_status from public.estimates where tenant_id = p_tenant and id = p_estimate for update;
  if not found or current_status <> 'draft' then raise exception 'Draft unavailable'; end if;
  update public.estimate_lines set
    description = case when p_changes ? 'description' then btrim(p_changes->>'description') else description end,
    unit = case when p_changes ? 'unit' then btrim(p_changes->>'unit') else unit end,
    quantity = case when p_changes ? 'quantity' then (p_changes->>'quantity')::numeric else quantity end,
    unit_price_cents = case when p_changes ? 'unitPriceCents' then (p_changes->>'unitPriceCents')::bigint else unit_price_cents end
  where tenant_id = p_tenant and estimate_id = p_estimate and id = p_line returning id into changed;
  if not found then raise exception 'Line unavailable'; end if;
  return changed;
end;
$$;
revoke all on function public.mcp_update_estimate_line(uuid,uuid,uuid,jsonb) from public, anon;
grant execute on function public.mcp_update_estimate_line(uuid,uuid,uuid,jsonb) to authenticated;
