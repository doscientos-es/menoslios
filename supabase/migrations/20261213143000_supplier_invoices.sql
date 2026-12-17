create table public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  supplier_id uuid,
  status text not null default 'draft' check (status in ('draft','registered','discarded')),
  draft jsonb not null default '{}' check (jsonb_typeof(draft) = 'object'),
  version integer not null default 1,
  number text,
  tax_id text,
  supplier_name text,
  issue_date date,
  accounting_date date,
  concept text,
  total_cents bigint,
  vat_breakdown jsonb,
  ledger_entry_id uuid unique,
  original_name text,
  original_path text,
  original_sha256 text,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  registered_at timestamptz,
  registered_by uuid,
  unique (id, tenant_id),
  foreign key (supplier_id, tenant_id) references public.suppliers(id, tenant_id) on delete restrict,
  foreign key (ledger_entry_id, tenant_id) references public.ledger_entries(id, tenant_id) on delete restrict,
  check ((status = 'registered') = (ledger_entry_id is not null)),
  constraint supplier_registered_fields check (status <> 'registered' or (
    supplier_id is not null and number is not null and tax_id is not null and supplier_name is not null
    and issue_date is not null and accounting_date is not null and concept is not null
    and total_cents > 0 and vat_breakdown is not null and registered_at is not null
  ))
);

create unique index supplier_invoices_fiscal_identity on public.supplier_invoices
  (tenant_id, tax_id, upper(number), extract(year from issue_date)) where status = 'registered';
create unique index supplier_invoices_registered_hash on public.supplier_invoices
  (tenant_id, original_sha256) where status = 'registered' and original_sha256 is not null;
create index supplier_invoices_tenant_date on public.supplier_invoices
  (tenant_id, accounting_date desc, id desc);
create index supplier_invoices_supplier on public.supplier_invoices (supplier_id, tenant_id);

create table public.supplier_invoice_due_dates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  invoice_id uuid not null,
  due_date date not null,
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  unique (id, tenant_id),
  foreign key (invoice_id, tenant_id) references public.supplier_invoices(id, tenant_id)
);
create index supplier_invoice_due_invoice on public.supplier_invoice_due_dates (invoice_id, tenant_id);
create index supplier_invoice_due_date on public.supplier_invoice_due_dates (tenant_id, due_date, id);

create table public.supplier_payments (
  id uuid primary key,
  tenant_id uuid not null,
  supplier_id uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  paid_on date not null,
  method text not null check (method in ('transfer','cash','card','other')),
  applications jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  unique (id, tenant_id),
  foreign key (supplier_id, tenant_id) references public.suppliers(id, tenant_id)
);
create index supplier_payments_tenant_date on public.supplier_payments (tenant_id, paid_on, id);

create table public.supplier_payment_applications (
  tenant_id uuid not null,
  payment_id uuid not null,
  due_id uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  primary key (payment_id, due_id),
  foreign key (payment_id, tenant_id) references public.supplier_payments(id, tenant_id),
  foreign key (due_id, tenant_id) references public.supplier_invoice_due_dates(id, tenant_id)
);
create index supplier_payment_applications_due on public.supplier_payment_applications (due_id, tenant_id);

create table public.supplier_payment_reversals (
  id uuid primary key,
  tenant_id uuid not null,
  payment_id uuid not null unique,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  created_by uuid not null,
  foreign key (payment_id, tenant_id) references public.supplier_payments(id, tenant_id)
);

do $$
declare table_name text;
begin
  foreach table_name in array array['supplier_invoices','supplier_invoice_due_dates',
    'supplier_payments','supplier_payment_applications','supplier_payment_reversals'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
    execute format(
      'create policy office_read on public.%I for select to authenticated using (
        public.has_role(tenant_id, array[''owner'', ''admin'']::public.app_role[])
      )', table_name);
  end loop;
end;
$$;

create view public.supplier_due_balances with (security_invoker = true) as
select d.*, d.amount_cents - coalesce((
  select sum(a.amount_cents)::bigint from public.supplier_payment_applications a
  where a.due_id = d.id and a.tenant_id = d.tenant_id
    and not exists (select 1 from public.supplier_payment_reversals r where r.payment_id = a.payment_id)
), 0) as pending_cents
from public.supplier_invoice_due_dates d;
revoke all on public.supplier_due_balances from public, anon, authenticated;
grant select on public.supplier_due_balances to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('supplier-invoice-originals','supplier-invoice-originals',false,6291456,
  array['application/pdf','image/jpeg','image/png','image/webp']);

create policy supplier_originals_read on storage.objects for select to authenticated using (
  bucket_id = 'supplier-invoice-originals' and exists (
    select 1 from public.supplier_invoices i
    where name like i.tenant_id::text || '/' || i.id::text || '/%'
      and (i.status = 'draft' or (i.status = 'registered' and name = i.original_path))
      and public.has_role(i.tenant_id, array['owner','admin']::public.app_role[])
  )
);
create policy supplier_originals_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'supplier-invoice-originals' and exists (
    select 1 from public.supplier_invoices i
    where storage.foldername(name) = array[i.tenant_id::text, i.id::text]
      and storage.filename(name) ~ '^[0-9a-f]{64}[.](pdf|jpg|png|webp)$'
      and i.status = 'draft'
      and public.has_role(i.tenant_id, array['owner','admin']::public.app_role[])
      and public.tenant_can_write(i.tenant_id)
  )
);

create function public.require_supplier_invoice_write(p_tenant uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.has_role(
    p_tenant, array['owner','admin']::public.app_role[]
  ) then raise exception 'Sin permiso para gestionar facturas recibidas' using errcode = '42501'; end if;
  if not public.tenant_can_write(p_tenant) then
    raise exception 'La empresa no puede modificar facturas recibidas' using errcode = 'P0402';
  end if;
end;
$$;
revoke all on function public.require_supplier_invoice_write(uuid) from public, anon, authenticated;

create function public.save_supplier_invoice_draft(
  p_tenant uuid, p_id uuid, p_version integer, p_draft jsonb, p_discard boolean
) returns integer language plpgsql security definer set search_path = '' as $$
declare invoice public.supplier_invoices%rowtype;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  if p_id is null or p_version is null or p_discard is null or p_draft is null
     or jsonb_typeof(p_draft) <> 'object' or octet_length(p_draft::text) > 40000 then
    raise exception 'Borrador inválido' using errcode = '22023';
  end if;
  if p_version = 0 and not p_discard then
    insert into public.supplier_invoices(id, tenant_id, draft, created_by)
      values (p_id, p_tenant, p_draft, (select auth.uid())) on conflict (id) do nothing;
  end if;
  select * into invoice from public.supplier_invoices where id = p_id and tenant_id = p_tenant for update;
  if not found or invoice.status = 'registered' then
    raise exception 'El borrador ya no está disponible' using errcode = 'P0002';
  end if;
  if invoice.version = p_version + 1 and invoice.draft = p_draft
     and invoice.status = (case when p_discard then 'discarded' else 'draft' end) then
    return invoice.version;
  end if;
  if invoice.status <> 'draft' or invoice.version <> p_version then
    raise exception 'El borrador ha cambiado. Vuelve a abrirlo.' using errcode = 'P0409';
  end if;
  update public.supplier_invoices set draft = p_draft, version = version + 1,
    status = case when p_discard then 'discarded' else 'draft' end where id = p_id
    returning version into invoice.version;
  return invoice.version;
end;
$$;

-- Serializes fiscal identities against concurrent writes through old ledger entry points.
create function public.lock_supplier_invoice_identity(p_tenant uuid, p_tax_id text, p_number text)
returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(
    p_tenant::text || ':' || p_tax_id || ':' || upper(btrim(p_number)), 0
  ));
$$;
revoke all on function public.lock_supplier_invoice_identity(uuid,text,text) from public, anon, authenticated;

create function public.protect_supplier_invoice_ledger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare normalized_tax_id text;
begin
  if tg_op <> 'INSERT' and exists (
    select 1 from public.supplier_invoices where ledger_entry_id = old.id
  ) then
    if tg_op = 'UPDATE' then
      if (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') then return new; end if;
    end if;
    raise exception 'El apunte pertenece a una factura recibida registrada' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.kind = 'expense' and nullif(btrim(new.document_number), '') is not null then
    normalized_tax_id := upper(regexp_replace(coalesce(new.counterparty_tax_id,''), '[[:space:].-]', '', 'g'));
    normalized_tax_id := regexp_replace(normalized_tax_id, '^ES([A-Z0-9]{9})$', '\1');
    if normalized_tax_id <> '' then
      perform public.lock_supplier_invoice_identity(new.tenant_id, normalized_tax_id, new.document_number);
      if exists (select 1 from public.supplier_invoices i where i.tenant_id = new.tenant_id
        and i.status = 'registered' and i.tax_id = normalized_tax_id
        and upper(i.number) = upper(btrim(new.document_number))
        and (i.accounting_date = new.entry_date or extract(year from i.issue_date) = extract(year from new.entry_date))
        and i.ledger_entry_id <> new.id
      ) then raise exception 'Ya existe una factura recibida para este gasto' using errcode = '23505'; end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_supplier_invoice_ledger() from public, anon, authenticated;
create trigger supplier_invoice_guard_ledger before insert or update or delete on public.ledger_entries
for each row execute function public.protect_supplier_invoice_ledger();

create function public.register_supplier_invoice(p_tenant uuid, p_id uuid, p_version integer, p_invoice jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  invoice public.supplier_invoices%rowtype;
  supplier public.suppliers%rowtype;
  company public.tenants%rowtype;
  entry public.ledger_entries%rowtype;
  supplier_key uuid := (p_invoice->>'supplierId')::uuid;
  project_key uuid := (p_invoice->>'projectId')::uuid;
  existing_key uuid := (p_invoice->>'existingEntryId')::uuid;
  invoice_number text := btrim(p_invoice->>'number');
  fiscal_id text := upper(regexp_replace(p_invoice->>'taxId', '[[:space:].-]', '', 'g'));
  issued date := (p_invoice->>'issueDate')::date;
  booked date := (p_invoice->>'accountingDate')::date;
  description text := btrim(p_invoice->>'concept');
  gross bigint := (p_invoice->>'totalCents')::bigint;
  taxes jsonb := p_invoice->'taxes';
  terms jsonb := p_invoice->'terms';
  term jsonb;
  term_total numeric := 0;
  term_date date;
  term_amount bigint;
  original jsonb := p_invoice->'original';
  original_hash text := original->>'hash';
  object_path text := original->>'path';
  file_name text := original->>'name';
  ledger_key uuid;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  select * into invoice from public.supplier_invoices where id = p_id and tenant_id = p_tenant for update;
  if not found then raise exception 'Factura no encontrada' using errcode = 'P0002'; end if;
  if invoice.status = 'registered' and invoice.version = p_version + 1 and invoice.draft->'registration' = p_invoice then
    return invoice.ledger_entry_id;
  end if;
  if invoice.status <> 'draft' or invoice.version is distinct from p_version then
    raise exception 'El borrador ha cambiado. Vuelve a abrirlo.' using errcode = 'P0409';
  end if;
  fiscal_id := regexp_replace(fiscal_id, '^ES([A-Z0-9]{9})$', '\1');
  if p_invoice->>'taxTreatment' is distinct from 'ordinary-eur'
     or not coalesce(char_length(invoice_number) between 1 and 100 and char_length(description) between 1 and 200
        and fiscal_id ~ '^[A-Z0-9]{9}$' and issued between date '1900-01-01' and date '9999-12-31'
        and booked between issued and date '9999-12-31' and gross between 1 and 99999999999, false)
     or taxes is null or not public.valid_ledger_vat_breakdown(taxes, gross) then
    raise exception 'Revisa el número, el NIF, las fechas, el total y el desglose de IVA' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(taxes) t
    where (t->>'rate')::numeric not in (4,10,21)
      or (t->>'baseCents')::bigint <= 0 or (t->>'vatCents')::bigint <= 0
      or abs((t->>'vatCents')::numeric - round((t->>'baseCents')::numeric * (t->>'rate')::numeric / 100)) > 1
  ) or (select count(distinct t->>'rate') from jsonb_array_elements(taxes) t) <> jsonb_array_length(taxes) then
    raise exception 'Solo se admiten facturas en EUR con IVA español ordinario, cuota conciliada y deducción completa' using errcode = '22023';
  end if;
  if terms is null or jsonb_typeof(terms) <> 'array' or jsonb_array_length(terms) not between 1 and 36 then
    raise exception 'Introduce entre uno y 36 vencimientos' using errcode = '22023';
  end if;
  for term in select value from jsonb_array_elements(terms) loop
    term_date := (term->>'date')::date;
    term_amount := (term->>'amountCents')::bigint;
    if not coalesce(term_date between issued and date '9999-12-31' and term_amount between 1 and gross, false) then
      raise exception 'Revisa la fecha y el importe de los vencimientos' using errcode = '22023';
    end if;
    term_total := term_total + term_amount;
  end loop;
  if term_total <> gross then raise exception 'Los vencimientos deben sumar el total de la factura' using errcode = '22023'; end if;
  select * into supplier from public.suppliers where id = supplier_key and tenant_id = p_tenant;
  if not found then raise exception 'Proveedor no encontrado' using errcode = 'P0002'; end if;
  select * into company from public.tenants where id = p_tenant;
  if project_key is not null and not exists (
    select 1 from public.estimates where id = project_key and tenant_id = p_tenant
  ) then raise exception 'Proyecto no encontrado' using errcode = 'P0002'; end if;
  if original is not null and original <> 'null'::jsonb then
    if not coalesce(original_hash ~ '^[0-9a-f]{64}$' and char_length(file_name) between 1 and 240
      and storage.foldername(object_path) = array[p_tenant::text, p_id::text]
      and storage.filename(object_path) ~ ('^' || original_hash || '[.](pdf|jpg|png|webp)$'), false)
      or not exists (select 1 from storage.objects where bucket_id = 'supplier-invoice-originals' and name = object_path)
    then raise exception 'No se encontró el original de la factura' using errcode = '22023'; end if;
  end if;
  perform public.lock_supplier_invoice_identity(p_tenant, fiscal_id, invoice_number);
  if exists (select 1 from public.supplier_invoices i where i.tenant_id = p_tenant and i.status = 'registered'
     and ((i.tax_id = fiscal_id and upper(i.number) = upper(invoice_number)
       and extract(year from i.issue_date) = extract(year from issued)) or i.original_sha256 = original_hash)
  ) then raise exception 'Ya existe una factura registrada con el mismo número fiscal o archivo' using errcode = '23505'; end if;
  if existing_key is null then
    if exists (select 1 from public.ledger_entries l where l.tenant_id = p_tenant and l.kind = 'expense'
      and (l.entry_date in (issued,booked) or extract(year from l.entry_date) = extract(year from issued))
      and upper(btrim(l.document_number)) = upper(invoice_number)
      and regexp_replace(upper(regexp_replace(l.counterparty_tax_id, '[[:space:].-]', '', 'g')), '^ES([A-Z0-9]{9})$', '\1') = fiscal_id
    ) then raise exception 'Existe un gasto con este NIF y número. Selecciona el apunte existente para vincularlo.' using errcode = '23505'; end if;
    insert into public.ledger_entries(tenant_id, kind, entry_date, concept, amount_cents, vat_rate,
      vat_breakdown, counterparty_name, counterparty_tax_id, document_number, estimate_id)
    values (p_tenant, 'expense', booked, description, gross, (taxes->0->>'rate')::numeric,
      taxes, supplier.name, fiscal_id, invoice_number, project_key) returning id into ledger_key;
  else
    select * into entry from public.ledger_entries where id = existing_key and tenant_id = p_tenant for update;
    if not found or entry.kind <> 'expense' or entry.entry_date <> booked or entry.amount_cents <> gross
       or entry.estimate_id is distinct from project_key
       or (nullif(btrim(entry.document_number),'') is not null and upper(btrim(entry.document_number)) <> upper(invoice_number))
       or (nullif(btrim(entry.counterparty_tax_id),'') is not null and
         regexp_replace(upper(regexp_replace(entry.counterparty_tax_id, '[[:space:].-]', '', 'g')), '^ES([A-Z0-9]{9})$', '\1') <> fiscal_id)
       or exists (select 1 from public.supplier_invoices i where i.ledger_entry_id = existing_key)
       or (
          entry.vat_breakdown is distinct from taxes
          and (entry.vat_breakdown is not null or jsonb_array_length(taxes) <> 1
            or entry.vat_rate <> (taxes->0->>'rate')::numeric
            or trunc(gross - gross * 100 / (100 + entry.vat_rate) + 0.5) <> (taxes->0->>'vatCents')::bigint)
       ) then raise exception 'El gasto existente no coincide con los datos fiscales, la fecha, el total o el proyecto' using errcode = '22023'; end if;
    ledger_key := entry.id;
  end if;
  update public.supplier_invoices set
    status = 'registered', version = version + 1, supplier_id = supplier_key, supplier_name = supplier.name,
    number = invoice_number, tax_id = fiscal_id, issue_date = issued, accounting_date = booked,
    concept = description, total_cents = gross, vat_breakdown = taxes, ledger_entry_id = ledger_key,
    original_path = object_path, original_sha256 = original_hash, original_name = file_name,
    draft = jsonb_build_object('registration', p_invoice, 'recipient',
      jsonb_build_object('name', company.name, 'taxId', company.tax_id)),
    registered_at = now(), registered_by = (select auth.uid())
  where id = p_id;
  insert into public.supplier_invoice_due_dates(tenant_id, invoice_id, due_date, amount_cents)
    select p_tenant, p_id, (value->>'date')::date, (value->>'amountCents')::bigint from jsonb_array_elements(terms);
  return ledger_key;
end;
$$;

create function public.record_supplier_payment(
  p_tenant uuid, p_operation uuid, p_supplier uuid, p_date date, p_method text, p_applications jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  prior public.supplier_payments%rowtype;
  item jsonb;
  due_key uuid;
  cents bigint;
  available bigint;
  total bigint := 0;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  if p_operation is null or p_date is null or p_method is null or p_method not in ('transfer','cash','card','other')
     or p_applications is null or jsonb_typeof(p_applications) <> 'object'
     or octet_length(p_applications::text) > 16000 or p_applications = '{}'::jsonb then
    raise exception 'Datos de pago inválidos' using errcode = '22023';
  end if;
  perform 1 from public.suppliers where id = p_supplier and tenant_id = p_tenant for update;
  if not found then raise exception 'Proveedor no encontrado' using errcode = 'P0002'; end if;
  select * into prior from public.supplier_payments where id = p_operation;
  if found then
    if prior.tenant_id = p_tenant and prior.supplier_id = p_supplier and prior.paid_on = p_date
       and prior.method = p_method and prior.applications = p_applications then return prior.id; end if;
    raise exception 'Clave de pago reutilizada con datos distintos' using errcode = '23505';
  end if;
  for due_key, item in select key::uuid, value from jsonb_each(p_applications) loop
    if jsonb_typeof(item) <> 'number' or item::text !~ '^[1-9][0-9]{0,10}$' then
      raise exception 'Importe de pago inválido' using errcode = '22023';
    end if;
    cents := item::text::bigint;
    select d.pending_cents into available from public.supplier_due_balances d
      join public.supplier_invoices i on i.id = d.invoice_id and i.tenant_id = d.tenant_id
      where d.id = due_key and d.tenant_id = p_tenant and i.supplier_id = p_supplier and i.status = 'registered';
    if not found or cents > available then
      raise exception 'El pago supera el saldo o contiene un vencimiento de otro proveedor' using errcode = '22023';
    end if;
    total := total + cents;
  end loop;
  insert into public.supplier_payments (id, tenant_id, supplier_id, amount_cents, paid_on, method, applications, created_by)
  values (p_operation, p_tenant, p_supplier, total, p_date, p_method, p_applications, (select auth.uid()));
  insert into public.supplier_payment_applications (tenant_id, payment_id, due_id, amount_cents)
    select p_tenant, p_operation, key::uuid, value::text::bigint from jsonb_each(p_applications);
  return p_operation;
end;
$$;

create function public.reverse_supplier_payment(p_tenant uuid, p_operation uuid, p_payment uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  supplier_key uuid;
  prior public.supplier_payment_reversals%rowtype;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  if p_operation is null or not coalesce(char_length(btrim(p_reason)) between 1 and 500, false) then
    raise exception 'Indica el motivo de la reversión' using errcode = '22023';
  end if;
  select supplier_id into supplier_key from public.supplier_payments where id = p_payment and tenant_id = p_tenant;
  if not found then raise exception 'Pago no encontrado' using errcode = 'P0002'; end if;
  perform 1 from public.suppliers where id = supplier_key and tenant_id = p_tenant for update;
  select * into prior from public.supplier_payment_reversals where payment_id = p_payment;
  if found then
    if prior.id = p_operation and prior.reason = btrim(p_reason) then return prior.id; end if;
    raise exception 'Este pago ya está revertido' using errcode = 'P0409';
  end if;
  insert into public.supplier_payment_reversals(id, tenant_id, payment_id, reason, created_by)
    values (p_operation, p_tenant, p_payment, btrim(p_reason), (select auth.uid()));
  return p_operation;
end;
$$;

revoke all on function public.save_supplier_invoice_draft(uuid,uuid,integer,jsonb,boolean),
  public.register_supplier_invoice(uuid,uuid,integer,jsonb),
  public.record_supplier_payment(uuid,uuid,uuid,date,text,jsonb),
  public.reverse_supplier_payment(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.save_supplier_invoice_draft(uuid,uuid,integer,jsonb,boolean),
  public.register_supplier_invoice(uuid,uuid,integer,jsonb),
  public.record_supplier_payment(uuid,uuid,uuid,date,text,jsonb),
  public.reverse_supplier_payment(uuid,uuid,uuid,text) to authenticated;

create function public.supplier_payment_options(p_tenant uuid, p_supplier uuid, p_invoice uuid)
returns table(id uuid, invoice_id uuid, due_date date, amount_cents bigint, pending_cents bigint, number text)
language sql stable security invoker set search_path = '' as $$
  select d.id, d.invoice_id, d.due_date, d.amount_cents, d.pending_cents, i.number
  from public.supplier_due_balances d
  join public.supplier_invoices i on i.id = d.invoice_id and i.tenant_id = d.tenant_id
  where d.tenant_id = p_tenant and i.supplier_id = p_supplier and d.pending_cents > 0
  order by (d.invoice_id = p_invoice) desc, d.due_date, d.id limit 100;
$$;

create function public.supplier_invoice_payment_history(p_tenant uuid, p_invoice uuid, p_offset integer)
returns table(id uuid, amount_cents bigint, paid_on date, method text, applications jsonb, supplier_payment_reversals jsonb)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.amount_cents, p.paid_on, p.method, p.applications,
    case when r.id is not null then jsonb_build_object('reason', r.reason) end
  from public.supplier_payments p
  left join public.supplier_payment_reversals r on r.tenant_id = p.tenant_id and r.payment_id = p.id
  where p.tenant_id = p_tenant and exists (
    select 1 from public.supplier_payment_applications a
    join public.supplier_invoice_due_dates d on d.id = a.due_id and d.tenant_id = a.tenant_id
    where a.tenant_id = p.tenant_id and a.payment_id = p.id and d.invoice_id = p_invoice
  )
  order by p.paid_on desc, p.id desc offset greatest(p_offset, 0) limit 26;
$$;

create function public.supplier_due_summary(p_tenant uuid, p_today date, p_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'pending', coalesce(sum(pending_cents), 0),
    'overdue', coalesce(sum(pending_cents) filter (where due_date < p_today), 0),
    'upcoming', coalesce(sum(pending_cents) filter (where due_date between p_today and p_today + least(greatest(p_days, 1), 90)), 0)
  )
  from public.supplier_due_balances where tenant_id = p_tenant;
$$;

create function public.supplier_invoice_export(p_tenant uuid, p_start date, p_end date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare snapshot jsonb;
begin
  if not public.has_role(p_tenant, array['owner','admin']::public.app_role[]) then
    raise exception 'Sin permiso para exportar' using errcode = '42501';
  end if;
  if not coalesce(p_end - p_start between 1 and 366, false) then
    raise exception 'Selecciona un periodo de hasta un año' using errcode = '22023';
  end if;
  if (select count(*) from public.supplier_invoices
      where tenant_id = p_tenant and status = 'registered' and accounting_date >= p_start and accounting_date < p_end) > 250 then
    raise exception 'El periodo contiene más de 250 facturas. Selecciona un periodo más corto.' using errcode = '22023';
  end if;
  with selected as (
    select i.* from public.supplier_invoices i where i.tenant_id = p_tenant and i.status = 'registered'
      and i.accounting_date >= p_start and i.accounting_date < p_end
  )
  select jsonb_build_object(
    'cutoff', statement_timestamp(),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) - 'draft' - 'created_by' - 'registered_by'
       || jsonb_build_object('pending', coalesce((select sum(d.pending_cents)
         from public.supplier_due_balances d where d.invoice_id = i.id and d.tenant_id = p_tenant), 0))
       order by i.accounting_date, i.id) from selected i), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object(
      'id', l.id, 'date', l.entry_date, 'concept', l.concept, 'total', l.amount_cents,
      'category', l.category, 'number', l.document_number, 'name', l.counterparty_name, 'tax_id', l.counterparty_tax_id
    ) order by l.entry_date, l.id) from public.ledger_entries l where l.tenant_id = p_tenant
      and l.kind = 'expense' and l.entry_date >= p_start and l.entry_date < p_end
      and not exists (select 1 from public.supplier_invoices i where i.ledger_entry_id = l.id)), '[]'::jsonb),
    'applications', coalesce((select jsonb_agg(jsonb_build_object(
      'invoice_id', d.invoice_id, 'due_id', d.id, 'payment_id', p.id, 'amount', a.amount_cents,
      'date', p.paid_on, 'method', p.method, 'reversed_at', r.created_at, 'reason', r.reason
    ) order by p.paid_on, p.id, d.id)
      from public.supplier_payment_applications a
      join public.supplier_invoice_due_dates d on d.id = a.due_id and d.tenant_id = a.tenant_id
      join selected i on i.id = d.invoice_id
      join public.supplier_payments p on p.id = a.payment_id and p.tenant_id = a.tenant_id
      left join public.supplier_payment_reversals r on r.payment_id = p.id and r.tenant_id = p_tenant
      where a.tenant_id = p_tenant), '[]'::jsonb)
  ) into snapshot;
  return snapshot;
end;
$$;

revoke all on function public.supplier_payment_options(uuid,uuid,uuid),
  public.supplier_invoice_payment_history(uuid,uuid,integer), public.supplier_due_summary(uuid,date,integer),
  public.supplier_invoice_export(uuid,date,date) from public, anon, authenticated;
grant execute on function public.supplier_payment_options(uuid,uuid,uuid),
  public.supplier_invoice_payment_history(uuid,uuid,integer), public.supplier_due_summary(uuid,date,integer),
  public.supplier_invoice_export(uuid,date,date) to authenticated;

create view public.supplier_invoice_list with (security_invoker = true) as
select i.*, d.pending_cents, d.next_due_date
from public.supplier_invoices i
left join lateral (
  select coalesce(sum(b.pending_cents), 0)::bigint as pending_cents,
    min(b.due_date) filter (where b.pending_cents > 0) as next_due_date
  from public.supplier_due_balances b where b.invoice_id = i.id and b.tenant_id = i.tenant_id
) d on i.status = 'registered';
revoke all on public.supplier_invoice_list from public, anon, authenticated;
grant select on public.supplier_invoice_list to authenticated;
