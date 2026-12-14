-- Reject reuse of a proforma operation UUID for a different request.
-- Preserve the existing RPC signature, privileges and original migration.
create or replace function public.prepare_customer_proforma(
  p_tenant uuid, p_id uuid, p_client uuid, p_estimate uuid, p_milestone uuid,
  p_concept text, p_total_cents integer, p_vat_rate numeric, p_valid_until date,
  p_payment_instructions text, p_customer_reference text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  seller public.tenants%rowtype;
  buyer public.clients%rowtype;
  quote public.estimates%rowtype;
  previous public.customer_proformas%rowtype;
  sequence_number bigint;
  local_date date := (now() at time zone 'Europe/Madrid')::date;
begin
  if actor is null or public.has_role(p_tenant, array['owner','admin']::public.app_role[]) is not true
    or public.company_onboarding_allows_workspace(p_tenant) is not true
    or public.tenant_can_write(p_tenant) is not true then
    raise exception 'No tienes permiso para preparar proformas.' using errcode = '42501';
  end if;
  -- The browser reuses the operation ID after a lost response or double submit.
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text || ':proforma:' || p_id::text, 0));
  select * into previous from public.customer_proformas where tenant_id = p_tenant and id = p_id;
  if found then
    if row(previous.client_id, previous.estimate_id, previous.milestone_id, previous.concept,
      previous.total_cents, previous.vat_rate, previous.valid_until, previous.payment_instructions,
      previous.customer_reference) is distinct from
      row(p_client, p_estimate, p_milestone, btrim(p_concept), p_total_cents, p_vat_rate,
        p_valid_until, btrim(coalesce(p_payment_instructions, '')), btrim(coalesce(p_customer_reference, ''))) then
      raise exception 'Ya existe una proforma para esta operación con otros datos.' using errcode = 'P0001';
    end if;
    return p_id;
  end if;
  select * into buyer from public.clients where tenant_id = p_tenant and id = p_client;
  if not found or buyer.archived_at is not null then
    raise exception 'Selecciona un cliente activo de esta empresa.' using errcode = '22023';
  end if;
  select * into strict seller from public.tenants where id = p_tenant;
  if p_estimate is not null then
    select * into quote from public.estimates
      where tenant_id = p_tenant and id = p_estimate and client_id = p_client
        and status in ('sent', 'accepted');
    if not found then
      raise exception 'El presupuesto no está enviado o aceptado, o no pertenece al cliente.' using errcode = '22023';
    end if;
  end if;
  if p_milestone is not null and not exists (
    select 1 from public.estimate_milestones where tenant_id = p_tenant
      and estimate_id = p_estimate and id = p_milestone
  ) then
    raise exception 'El plazo no pertenece a este presupuesto.' using errcode = '22023';
  end if;

  insert into app_private.customer_proforma_counters as counter (tenant_id, last_number)
    values (p_tenant, 1) on conflict (tenant_id) do update
      set last_number = counter.last_number + 1 returning last_number into sequence_number;

  insert into public.customer_proformas (
    tenant_id, id, number, client_id, estimate_id, milestone_id, estimate_number,
    concept, total_cents, vat_rate, document_date, valid_until, payment_instructions,
    customer_reference, issuer, recipient, created_by
  ) values (
    p_tenant, p_id, 'PF-' || lpad(sequence_number::text, greatest(5, length(sequence_number::text)), '0'),
    p_client, p_estimate, p_milestone, quote.number, btrim(p_concept), p_total_cents, p_vat_rate,
    local_date, p_valid_until, btrim(coalesce(p_payment_instructions, '')),
    btrim(coalesce(p_customer_reference, '')),
    jsonb_build_object('name', coalesce(nullif(btrim(seller.legal_name), ''), seller.name),
      'taxId', seller.tax_id, 'address', seller.address, 'locality',
      concat_ws(' ', nullif(seller.postal_code, ''), nullif(seller.city, '')),
      'email', seller.email, 'logoUrl', seller.logo_url, 'brandColor', seller.brand_color),
    jsonb_build_object('name', buyer.name, 'taxId', buyer.tax_id,
      'address', coalesce(nullif(buyer.billing_address, ''), buyer.address),
      'locality', concat_ws(' ', nullif(buyer.billing_postal_code, ''), nullif(buyer.billing_city, '')),
      'email', buyer.email), actor
  );
  return p_id;
end;
$$;
