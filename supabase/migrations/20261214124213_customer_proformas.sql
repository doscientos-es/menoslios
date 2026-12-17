-- Commercial documents only: no writes to invoices, settlements, estimates or ledger.
create table app_private.customer_proforma_counters (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  last_number bigint not null check (last_number > 0)
);
revoke all on app_private.customer_proforma_counters from public, anon, authenticated;

create table public.customer_proformas (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  id uuid not null,
  number text not null,
  client_id uuid not null,
  estimate_id uuid,
  milestone_id uuid,
  estimate_number text,
  concept text not null check (char_length(btrim(concept)) between 1 and 200),
  total_cents integer not null check (total_cents between 1 and 1000000000),
  vat_rate numeric(5,2) not null check (vat_rate between 0 and 100),
  document_date date not null,
  valid_until date check (valid_until >= document_date),
  payment_instructions text not null check (char_length(payment_instructions) <= 500),
  customer_reference text not null check (char_length(customer_reference) <= 100),
  issuer jsonb not null,
  recipient jsonb not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  primary key (tenant_id, id),
  unique (tenant_id, number),
  check (milestone_id is null or estimate_id is not null)
);
create index customer_proformas_listing on public.customer_proformas (tenant_id, created_at desc, id desc);
alter table public.customer_proformas enable row level security;
revoke all on public.customer_proformas from public, anon, authenticated;
grant select on public.customer_proformas to authenticated;
create policy customer_proformas_read on public.customer_proformas for select to authenticated using (
  public.company_onboarding_allows_workspace(tenant_id)
  and public.has_role(tenant_id, array['owner','admin']::public.app_role[])
);

create function public.prepare_customer_proforma(
  p_tenant uuid, p_id uuid, p_client uuid, p_estimate uuid, p_milestone uuid,
  p_concept text, p_total_cents integer, p_vat_rate numeric, p_valid_until date,
  p_payment_instructions text, p_customer_reference text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  seller public.tenants%rowtype;
  buyer public.clients%rowtype;
  quote public.estimates%rowtype;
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
  if exists (select 1 from public.customer_proformas where tenant_id = p_tenant and id = p_id) then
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

create function public.cancel_customer_proforma(p_tenant uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.has_role(p_tenant, array['owner','admin']::public.app_role[]) is not true
    or public.company_onboarding_allows_workspace(p_tenant) is not true
    or public.tenant_can_write(p_tenant) is not true then
    raise exception 'No tienes permiso para anular proformas.' using errcode = '42501';
  end if;
  update public.customer_proformas set cancelled_at = coalesce(cancelled_at, now())
    where tenant_id = p_tenant and id = p_id;
  if not found then
    raise exception 'No se encontró la proforma.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.prepare_customer_proforma(uuid, uuid, uuid, uuid, uuid, text, integer, numeric, date, text, text) from public, anon;
revoke all on function public.cancel_customer_proforma(uuid, uuid) from public, anon;
grant execute on function public.prepare_customer_proforma(uuid, uuid, uuid, uuid, uuid, text, integer, numeric, date, text, text) to authenticated;
grant execute on function public.cancel_customer_proforma(uuid, uuid) to authenticated;
