alter table public.supplier_invoices
  add column document_type text not null default 'ordinary' check (document_type in ('ordinary','simplified','difference','replacement')),
  add column tax_country text not null default 'ES' check (tax_country ~ '^[A-Z]{2}$'),
  add column fiscal jsonb,
  add column details jsonb,
  add column reception_number bigint;

drop index public.supplier_invoices_fiscal_identity;
create unique index supplier_invoices_fiscal_identity on public.supplier_invoices
  (tenant_id, tax_country, tax_id, upper(number), extract(year from issue_date)) where status = 'registered';
create unique index supplier_invoices_reception on public.supplier_invoices(tenant_id, reception_number);
alter table public.supplier_invoices drop constraint supplier_registered_fields;
alter table public.supplier_invoices add constraint supplier_registered_fields check (
  status <> 'registered' or (
    supplier_id is not null and number is not null and tax_id is not null and supplier_name is not null
    and issue_date is not null and accounting_date is not null and concept is not null
    and total_cents is not null and (vat_breakdown is not null or fiscal is not null)
    and registered_at is not null
  )
);

create table public.supplier_invoice_profiles (
  supplier_id uuid not null,
  tenant_id uuid not null,
  legal_name text not null check (char_length(btrim(legal_name)) between 1 and 200),
  tax_id text check (tax_id is null or tax_id ~ '^[A-Z0-9]{2,40}$'),
  tax_country text not null check (tax_country ~ '^[A-Z]{2}$'),
  billing_address text not null check (char_length(billing_address) <= 500),
  payment_days integer not null check (payment_days between 0 and 365),
  payment_method text not null check (payment_method in ('transfer','cash','card','other')),
  expense_category text not null check (char_length(expense_category) <= 120),
  iban text check (iban is null or iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  accounting_code text not null check (char_length(accounting_code) <= 40),
  notes text not null check (char_length(notes) <= 2000),
  archived_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (supplier_id, tenant_id),
  foreign key (supplier_id, tenant_id) references public.suppliers(id, tenant_id)
);
create unique index supplier_invoice_profiles_tax_id on public.supplier_invoice_profiles(tenant_id,tax_country,tax_id)
  where tax_id is not null;

create table public.supplier_invoice_rectifications (
  tenant_id uuid not null,
  invoice_id uuid not null,
  original_id uuid not null,
  primary key (invoice_id, original_id),
  foreign key (invoice_id,tenant_id) references public.supplier_invoices(id,tenant_id),
  foreign key (original_id,tenant_id) references public.supplier_invoices(id,tenant_id),
  check (invoice_id <> original_id)
);
create index supplier_invoice_rectifications_origin on public.supplier_invoice_rectifications(original_id,tenant_id);

create table public.supplier_invoice_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  invoice_id uuid not null,
  storage_path text not null unique,
  name text not null check (char_length(name) between 1 and 240),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  role text not null check (role in ('original','attachment','customs','delivery')),
  mime_type text not null,
  size_bytes integer not null check (size_bytes between 1 and 6291456),
  created_at timestamptz not null default now(),
  created_by uuid not null,
  foreign key (invoice_id,tenant_id) references public.supplier_invoices(id,tenant_id)
);
create index supplier_invoice_documents_invoice on public.supplier_invoice_documents(invoice_id,tenant_id);

do $$
declare item text;
begin
  foreach item in array array['supplier_invoice_profiles','supplier_invoice_rectifications','supplier_invoice_documents'] loop
    execute format('alter table public.%I enable row level security', item);
    execute format('revoke all on public.%I from public, anon, authenticated', item);
    execute format('grant select on public.%I to authenticated', item);
    execute format('create policy office_read on public.%I for select to authenticated using (
      public.has_role(tenant_id, array[''owner'',''admin'']::public.app_role[])
    )', item);
  end loop;
end;
$$;

alter table public.ledger_entries add column supplier_fiscal jsonb;
alter table public.ledger_entries drop constraint ledger_entries_amount_cents_check;
alter table public.ledger_entries add constraint ledger_entries_amount_cents_check check (
  (amount_cents <> 0 and (kind = 'income' or amount_cents > 0))
  or (kind = 'expense' and supplier_fiscal is not null)
);

-- Guard the projection against writes through the old ledger API. Run as the caller,
-- so only the owning financial RPC may create or change the projected fields.
create function public.check_supplier_fiscal_writer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated','anon','service_role') and (
    (tg_op = 'INSERT' and new.supplier_fiscal is not null)
    or (tg_op = 'UPDATE' and new.supplier_fiscal is distinct from old.supplier_fiscal)
  ) then raise exception 'La proyección fiscal se genera al registrar una factura recibida' using errcode = '42501'; end if;
  return new;
end;
$$;
revoke all on function public.check_supplier_fiscal_writer() from public, anon, authenticated;
create trigger supplier_fiscal_writer before insert or update on public.ledger_entries
for each row execute function public.check_supplier_fiscal_writer();

create function public.normalize_supplier_tax_id(p_country text, p_id text) returns text
language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(
    upper(regexp_replace(btrim(coalesce(p_id,'')), '[[:space:].-]', '', 'g')),
    case when p_country = 'ES' then '^ES([A-Z0-9]{9})$' else '^$' end, '\1'
  ), '');
$$;
revoke all on function public.normalize_supplier_tax_id(text,text) from public, anon, authenticated;

create function public.save_supplier_invoice_profile(p_tenant uuid, p_supplier uuid, p_data jsonb, p_expected timestamptz)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  country text := upper(btrim(p_data->>'taxCountry'));
  profile public.supplier_invoice_profiles%rowtype;
  archived boolean := coalesce((p_data->>'archived')::boolean,false);
  next_iban text := nullif(upper(regexp_replace(coalesce(p_data->>'iban',''),'[[:space:]]','','g')),'');
begin
  perform public.require_supplier_invoice_write(p_tenant);
  perform 1 from public.suppliers where id = p_supplier and tenant_id = p_tenant for update;
  if not found then raise exception 'Proveedor no encontrado' using errcode = 'P0002'; end if;
  select * into profile from public.supplier_invoice_profiles where supplier_id = p_supplier and tenant_id = p_tenant;
  if profile.updated_at is distinct from p_expected then
    raise exception 'La ficha ha cambiado. Vuelve a abrirla.' using errcode = 'P0409';
  end if;
  if next_iban is distinct from profile.iban and next_iban is not null
     and (p_data->>'ibanVerified') is distinct from 'true' then
    raise exception 'Confirma que el IBAN se ha verificado por un canal independiente' using errcode = '22023';
  end if;
  insert into public.supplier_invoice_profiles as existing (
    supplier_id,tenant_id,legal_name,tax_country,tax_id,billing_address,
    payment_days,payment_method,expense_category,iban,accounting_code,notes,archived_at
  ) values (p_supplier,p_tenant,btrim(p_data->>'legalName'),country,
    public.normalize_supplier_tax_id(country,p_data->>'taxId'),coalesce(btrim(p_data->>'billingAddress'),''),
    (p_data->>'paymentDays')::integer,p_data->>'paymentMethod',coalesce(btrim(p_data->>'expenseCategory'),''),
    next_iban,coalesce(btrim(p_data->>'accountingCode'),''),coalesce(btrim(p_data->>'notes'),''),
    case when archived then coalesce(profile.archived_at,clock_timestamp()) end
  ) on conflict (supplier_id,tenant_id) do update set
    legal_name = excluded.legal_name, tax_country = excluded.tax_country, tax_id = excluded.tax_id,
    billing_address = excluded.billing_address, payment_days = excluded.payment_days, payment_method = excluded.payment_method,
    expense_category = excluded.expense_category, iban = excluded.iban, accounting_code = excluded.accounting_code,
    notes = excluded.notes, archived_at = excluded.archived_at, updated_at = clock_timestamp()
  returning existing.updated_at into profile.updated_at;
  return profile.updated_at;
end;
$$;

-- Aggregates one canonical set of groups. A base is represented once, even
-- when the same group carries VAT, withholding and surcharge.
create function public.supplier_fiscal_totals(p_rows jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with lines as (
    select (row->>'baseCents')::bigint base, (row->>'vatCents')::bigint vat,
      (row->>'deductibleCents')::bigint deductible, (row->>'surchargeCents')::bigint surcharge,
      (row->>'withholdingCents')::bigint withholding, row->>'regime' regime
    from jsonb_array_elements(p_rows) row
  ), totals as (
    select coalesce(sum(base),0) base, coalesce(sum(vat),0) vat,
      coalesce(sum(vat) filter (where regime in ('reverse','eu')),0) self_assessed,
      coalesce(sum(vat) filter (where regime = 'import'),0) customs_vat,
      coalesce(sum(deductible),0) deductible, coalesce(sum(surcharge),0) surcharge,
      coalesce(sum(withholding),0) withholding
    from lines
  )
  select jsonb_build_object('baseCents',base,'supportedCents',vat,'selfAssessedCents',self_assessed,
    'customsVatCents',customs_vat,'deductibleCents',deductible,'withholdingCents',withholding,'surchargeCents',surcharge,
    'economicCents',base + vat - deductible + surcharge,
    'grossCents',base + vat - self_assessed - customs_vat + surcharge,
    'payableCents',base + vat - self_assessed - customs_vat + surcharge - withholding)
  from totals;
$$;
revoke all on function public.supplier_fiscal_totals(jsonb) from public, anon, authenticated;

create function public.supplier_fiscal_rows(p_rows jsonb,p_allow_negative boolean,p_allow_zero boolean) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  line jsonb;
  rate numeric;
  regime text;
  base bigint;
  vat bigint;
  deduction bigint;
  surcharge bigint;
  withholding bigint;
  result jsonb := '[]'::jsonb;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 30 then
    raise exception 'Añade entre uno y 30 grupos de impuestos' using errcode = '22023';
  end if;
  for line in select value from jsonb_array_elements(p_rows) loop
    regime := line->>'regime';
    rate := (line->>'rate')::numeric;
    base := (line->>'baseCents')::bigint;
    vat := (line->>'vatCents')::bigint;
    deduction := (line->>'deductibleCents')::bigint;
    surcharge := (line->>'surchargeCents')::bigint;
    withholding := (line->>'withholdingCents')::bigint;
    if not coalesce(regime in ('ordinary','exempt','outside','reverse','eu','import')
      and rate between 0 and 100 and rate = round(rate,2)
      and abs(base::numeric) <= 99999999999 and (base <> 0 or p_allow_zero)
      and (p_allow_negative or base >= 0)
      and abs(vat::numeric) <= 99999999999 and abs(surcharge::numeric) <= abs(base::numeric)
      and abs(withholding::numeric) <= abs(base::numeric)
      and deduction between least(0,vat) and greatest(0,vat)
      and (vat = 0 or sign(vat) = sign(base))
      and (surcharge = 0 or sign(surcharge) = sign(base))
      and (withholding = 0 or sign(withholding) = sign(base))
      and (regime = 'ordinary' or surcharge = 0)
      and ((regime in ('exempt','outside') and rate = 0 and vat = 0 and coalesce(length(btrim(line->>'reason')),0) between 1 and 200)
        or (regime not in ('exempt','outside') and rate > 0 and abs(vat - round(base::numeric * rate / 100)) <= 1)),
      false) then
      raise exception 'Revisa la base, la cuota, la deducción y el régimen de cada grupo fiscal' using errcode = '22023';
    end if;
    result := result || jsonb_build_array(jsonb_build_object('regime',regime,'rate',rate,
      'baseCents',base,'vatCents',vat,'deductibleCents',deduction,'surchargeCents',surcharge,
      'withholdingCents',withholding,'reason',nullif(btrim(line->>'reason'),'')));
  end loop;
  return result;
end;
$$;
revoke all on function public.supplier_fiscal_rows(jsonb,boolean,boolean) from public, anon, authenticated;

create function public.supplier_invoice_tax_rows(p_invoice public.supplier_invoices) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce((p_invoice).fiscal->'adjustmentRows', (
    select jsonb_agg(row || jsonb_build_object('regime','ordinary','deductibleCents',row->'vatCents',
      'surchargeCents',0,'withholdingCents',0)) from jsonb_array_elements((p_invoice).vat_breakdown) row
  ),'[]'::jsonb);
$$;
revoke all on function public.supplier_invoice_tax_rows(public.supplier_invoices) from public, anon, authenticated;

create function public.supplier_invoice_adjust_rows(p_document jsonb, p_prior jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with groups as (
    select (row->>'rate')::numeric rate,row->>'regime' regime,row->>'reason' reason,
      sum((row->>'baseCents')::bigint * direction) base,
      sum((row->>'vatCents')::bigint * direction) vat,
      sum((row->>'deductibleCents')::bigint * direction) deductible,
      sum((row->>'surchargeCents')::bigint * direction) surcharge,
      sum((row->>'withholdingCents')::bigint * direction) withholding
    from (
      select value row, 1::numeric direction from jsonb_array_elements(p_document)
      union all
      select value row, -1::numeric direction from jsonb_array_elements(p_prior)
    ) changes
    group by 1,2,3
  )
  select coalesce(jsonb_agg(jsonb_build_object('rate',rate,'regime',regime,'reason',reason,'baseCents',base,
    'vatCents',vat,'deductibleCents',deductible,'surchargeCents',surcharge,'withholdingCents',withholding)
    order by regime,rate,reason) filter (where base <> 0 or vat <> 0 or deductible <> 0 or surcharge <> 0 or withholding <> 0),'[]'::jsonb)
  from groups;
$$;
revoke all on function public.supplier_invoice_adjust_rows(jsonb,jsonb) from public, anon, authenticated;

revoke all on function public.save_supplier_invoice_profile(uuid,uuid,jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.save_supplier_invoice_profile(uuid,uuid,jsonb,timestamptz) to authenticated;

create function public.register_supplier_fiscal_invoice(p_tenant uuid, p_id uuid, p_version integer, p_payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  invoice public.supplier_invoices%rowtype;
  supplier public.suppliers%rowtype;
  profile public.supplier_invoice_profiles%rowtype;
  company public.tenants%rowtype;
  original_invoice public.supplier_invoices%rowtype;
  supplier_key uuid := (p_payload->>'supplierId')::uuid;
  project_key uuid := (p_payload->>'projectId')::uuid;
  existing_key uuid := (p_payload->>'existingEntryId')::uuid;
  invoice_number text := btrim(p_payload->>'number');
  country text := upper(btrim(p_payload->>'taxCountry'));
  fiscal_id text := public.normalize_supplier_tax_id(country,p_payload->>'taxId');
  issued date := (p_payload->>'issueDate')::date;
  booked date := (p_payload->>'accountingDate')::date;
  operated date := nullif(p_payload->>'operationDate','')::date;
  received date := (p_payload->>'receivedDate')::date;
  fiscal_period text := p_payload->>'taxPeriod';
  description text := btrim(p_payload->>'concept');
  category text := coalesce(btrim(p_payload->>'category'),'');
  selected_type text := p_payload->>'documentType';
  terms jsonb := p_payload->'terms';
  invoice_lines jsonb := p_payload->'lines';
  document_rows jsonb;
  applied_rows jsonb;
  prior_rows jsonb := '[]'::jsonb;
  original_ids uuid[] := '{}';
  original_key uuid;
  document_totals jsonb;
  totals jsonb;
  term_sum numeric;
  payable bigint;
  original jsonb := p_payload->'original';
  object_path text := original->>'path';
  file_name text := original->>'name';
  original_hash text := original->>'hash';
  object_metadata jsonb;
  ledger_key uuid;
  registration_number bigint;
  selected_projects uuid[];
  matches_historical boolean;
  tax_state text;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  select * into invoice from public.supplier_invoices where id = p_id and tenant_id = p_tenant for update;
  if not found then raise exception 'Factura no encontrada' using errcode = 'P0002'; end if;
  if invoice.status = 'registered' and invoice.version = p_version + 1 and invoice.draft->'registration' = p_payload then
    return invoice.ledger_entry_id;
  end if;
  if invoice.status <> 'draft' or invoice.version is distinct from p_version then
    raise exception 'El borrador ha cambiado. Vuelve a abrirlo.' using errcode = 'P0409';
  end if;
  if not coalesce(selected_type in ('ordinary','simplified','difference','replacement')
    and p_payload->>'currency' = 'EUR'
    and p_payload->>'confirmed' = 'true'
    and p_payload->>'source' in ('manual','ocr','import')
    and country ~ '^[A-Z]{2}$' and fiscal_id ~ '^[A-Z0-9]{2,40}$'
    and (country <> 'ES' or length(fiscal_id) = 9)
    and length(invoice_number) between 1 and 100 and length(description) between 1 and 200
    and length(category) <= 120
    and issued between date '1900-01-01' and date '9999-12-31'
    and received between issued and date '9999-12-31'
    and booked between issued and date '9999-12-31'
    and fiscal_period ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'
    and (operated is null or operated between date '1900-01-01' and date '9999-12-31'),false) then
    raise exception 'Revisa la identidad fiscal, fechas, tipo de documento y moneda' using errcode = '22023';
  end if;

  document_rows := public.supplier_fiscal_rows(p_payload->'taxes',selected_type = 'difference',selected_type = 'replacement');
  document_totals := public.supplier_fiscal_totals(document_rows);
  if (p_payload->>'documentPayableCents')::bigint is distinct from (document_totals->>'payableCents')::bigint then
    raise exception 'El total del documento no coincide con los impuestos registrados' using errcode = '22023';
  end if;
  if invoice_lines is null or jsonb_typeof(invoice_lines) <> 'array' or jsonb_array_length(invoice_lines) > 160 then
    raise exception 'El detalle de líneas no es válido' using errcode = '22023';
  end if;
  if jsonb_array_length(invoice_lines) > 0 then
    if exists (
      select 1 from jsonb_array_elements(invoice_lines) line
      where not coalesce(char_length(btrim(line->>'description')) between 1 and 200
        and (line->>'quantity')::numeric > 0 and (line->>'quantity')::numeric <= 999999999
        and abs((line->>'unitCents')::numeric) <= 99999999999
        and (line->>'discountPercent')::numeric between 0 and 100
        and abs((line->>'roundingCents')::bigint) <= 1
        and (line->>'baseCents')::bigint = round((line->>'quantity')::numeric * (line->>'unitCents')::numeric
          * (100 - (line->>'discountPercent')::numeric) / 100) + (line->>'roundingCents')::bigint
        and (line->>'vatCents')::bigint is not null
        and (line->>'rate')::numeric between 0 and 100,false)
        or (nullif(line->>'catalogId','') is not null and not exists (
          select 1 from public.catalog_items c where c.id = (line->>'catalogId')::uuid and c.tenant_id = p_tenant
        ))
    ) or exists (
      with document_groups as (
        select row->>'regime' regime,(row->>'rate')::numeric rate,
          sum((row->>'baseCents')::bigint) base,sum((row->>'vatCents')::bigint) vat
        from jsonb_array_elements(document_rows) row group by 1,2
      ), detail_groups as (
        select row->>'regime' regime,(row->>'rate')::numeric rate,
          sum((row->>'baseCents')::bigint) base,sum((row->>'vatCents')::bigint) vat
        from jsonb_array_elements(invoice_lines) row group by 1,2
      )
      select 1 from document_groups d full join detail_groups l using(regime,rate)
        where d.base is distinct from l.base or d.vat is distinct from l.vat
    ) then raise exception 'Las líneas deben cuadrar con las bases y cuotas por régimen y tipo' using errcode = '22023'; end if;
  end if;

  perform public.lock_supplier_invoice_identity(p_tenant,fiscal_id,invoice_number);
  -- Serialize rectification, treasury and master-data writes for this supplier.
  select * into supplier from public.suppliers where id = supplier_key and tenant_id = p_tenant for update;
  if not found then raise exception 'Proveedor no encontrado' using errcode = 'P0002'; end if;
  select * into profile from public.supplier_invoice_profiles where supplier_id = supplier_key and tenant_id = p_tenant;
  select * into company from public.tenants where id = p_tenant;
  if (profile.archived_at is not null and selected_type in ('ordinary','simplified'))
     or (profile.tax_id is not null and (profile.tax_country <> country or profile.tax_id <> fiscal_id)) then
    raise exception 'El proveedor está archivado o la identidad fiscal no coincide con su ficha' using errcode = '22023';
  end if;

  applied_rows := document_rows;
  if selected_type in ('difference','replacement') then
    if not coalesce(length(btrim(p_payload->>'reason')) between 1 and 500,false)
       or jsonb_typeof(p_payload->'originalIds') is distinct from 'array'
       or jsonb_array_length(p_payload->'originalIds') not between 1 and 30 then
      raise exception 'Selecciona los originales e indica el motivo de rectificación' using errcode = '22023';
    end if;
    original_ids := array(select distinct value::uuid from jsonb_array_elements_text(p_payload->'originalIds') order by 1);
    foreach original_key in array original_ids loop
      select * into original_invoice from public.supplier_invoices
        where id = original_key and tenant_id = p_tenant and status = 'registered' and supplier_id = supplier_key;
      if not found or original_invoice.document_type not in ('ordinary','simplified')
         or original_invoice.tax_id <> fiscal_id or original_invoice.tax_country <> country
         or original_invoice.issue_date > issued then
        raise exception 'Referencia rectificativa incompatible' using errcode = '22023';
      end if;
      prior_rows := prior_rows || public.supplier_invoice_tax_rows(original_invoice);
    end loop;
    if selected_type = 'replacement' then
      if exists (
        select 1 from public.supplier_invoice_rectifications r
        where r.tenant_id = p_tenant and r.original_id = any(original_ids)
          and exists (select 1 from public.supplier_invoice_rectifications other
            where other.invoice_id = r.invoice_id and other.tenant_id = p_tenant and not(other.original_id = any(original_ids)))
      ) then raise exception 'La sustitución debe incluir todos los originales de los ajustes previos relacionados' using errcode = '22023'; end if;
      for original_invoice in
        select i.* from public.supplier_invoices i where i.tenant_id = p_tenant and exists (
          select 1 from public.supplier_invoice_rectifications r
          where r.invoice_id = i.id and r.tenant_id = p_tenant and r.original_id = any(original_ids)
        )
      loop
        prior_rows := prior_rows || public.supplier_invoice_tax_rows(original_invoice);
      end loop;
      applied_rows := public.supplier_invoice_adjust_rows(document_rows,prior_rows);
    end if;

    -- Preserve direct attribution. Split/operational allocations stay immutable;
    -- their signed correction is assigned through the existing allocation history.
    select array_agg(distinct l.estimate_id) into selected_projects
    from public.supplier_invoices i join public.ledger_entries l on l.id = i.ledger_entry_id and l.tenant_id = p_tenant
    where i.id = any(original_ids) and i.tenant_id = p_tenant;
    if cardinality(selected_projects) = 1 and project_key is null then project_key := selected_projects[1]; end if;
  end if;
  totals := public.supplier_fiscal_totals(applied_rows);
  payable := (totals->>'payableCents')::bigint;
  if abs(payable::numeric) > 99999999999
     or (selected_type in ('ordinary','simplified') and payable <= 0)
     or (selected_type in ('difference','replacement') and applied_rows = '[]'::jsonb) then
    raise exception 'El ajuste o el saldo exigible no es válido' using errcode = '22023';
  end if;
  if not coalesce(jsonb_typeof(terms) = 'array' and jsonb_array_length(terms) <= 36,false) then
    raise exception 'Revisa el calendario de vencimientos' using errcode = '22023';
  end if;
  select coalesce(sum((term->>'amountCents')::bigint),0) into term_sum from jsonb_array_elements(terms) term;
  if term_sum <> greatest(payable,0) or exists (
    select 1 from jsonb_array_elements(terms) t where not coalesce(
      (t->>'date')::date between issued and date '9999-12-31' and
      (t->>'amountCents')::bigint between 1 and 99999999999,false)
  ) then raise exception 'Los vencimientos deben sumar el saldo exigible del ajuste' using errcode = '22023'; end if;
  if project_key is not null and not exists (
    select 1 from public.estimates where id = project_key and tenant_id = p_tenant
  ) then raise exception 'Proyecto no encontrado' using errcode = 'P0002'; end if;
  if original is not null and original <> 'null'::jsonb then
    if not coalesce(original_hash ~ '^[0-9a-f]{64}$' and char_length(file_name) between 1 and 240
      and storage.foldername(object_path) = array[p_tenant::text,p_id::text]
      and storage.filename(object_path) ~ ('^' || original_hash || '[.](pdf|jpg|png|webp)$'),false)
    then raise exception 'Original inválido' using errcode = '22023'; end if;
    select metadata into object_metadata from storage.objects where bucket_id = 'supplier-invoice-originals' and name = object_path;
    if not found or not coalesce((object_metadata->>'size')::integer between 1 and 6291456
      and object_metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png','image/webp'),false)
    then raise exception 'No se encontró el original de la factura' using errcode = '22023'; end if;
  end if;
  if exists (select 1 from public.supplier_invoices i where i.tenant_id = p_tenant and i.status = 'registered'
     and ((i.tax_country = country and i.tax_id = fiscal_id and upper(i.number) = upper(invoice_number)
       and extract(year from i.issue_date) = extract(year from issued)) or i.original_sha256 = original_hash)
  ) then raise exception 'Ya existe una factura registrada con el mismo número fiscal o archivo' using errcode = '23505'; end if;
  if existing_key is null and exists (select 1 from public.ledger_entries l
    where l.tenant_id = p_tenant and l.kind = 'expense' and l.supplier_fiscal is null
      and extract(year from l.entry_date) in (extract(year from issued),extract(year from booked))
      and upper(btrim(l.document_number)) = upper(invoice_number)
      and public.normalize_supplier_tax_id(country,l.counterparty_tax_id) = fiscal_id
      and not exists (select 1 from public.supplier_invoices i where i.ledger_entry_id = l.id)
  ) then raise exception 'Existe un gasto con este NIF y número. Selecciona el apunte existente para vincularlo.' using errcode = '23505'; end if;

  tax_state := case when p_payload->>'cashBasis' = 'true' or p_payload->>'capitalGood' = 'true'
    then 'review' else 'recorded' end;
  if existing_key is not null then
    if selected_type not in ('ordinary','simplified') or tax_state <> 'recorded' or exists (
      select 1 from jsonb_array_elements(document_rows) r where r->>'regime' <> 'ordinary'
        or r->'vatCents' <> r->'deductibleCents' or (r->>'surchargeCents')::bigint <> 0 or (r->>'withholdingCents')::bigint <> 0
    ) then raise exception 'Vincula gastos históricos únicamente cuando su tratamiento fiscal sea equivalente' using errcode = '22023'; end if;
    perform 1 from public.ledger_entries where id = existing_key and tenant_id = p_tenant for update;
    select exists (
      select 1 from public.ledger_entries l where l.id = existing_key and l.tenant_id = p_tenant and l.kind = 'expense'
        and l.supplier_fiscal is null and l.amount_cents = payable and l.entry_date = booked
        and l.estimate_id is not distinct from project_key
        and ((nullif(btrim(l.counterparty_tax_id),'') is null) or public.normalize_supplier_tax_id(country,l.counterparty_tax_id) = fiscal_id)
        and ((nullif(btrim(l.document_number),'') is null) or upper(btrim(l.document_number)) = upper(invoice_number))
        and not exists (select 1 from public.supplier_invoices i where i.ledger_entry_id = l.id)
        and public.supplier_invoice_adjust_rows(document_rows,coalesce((
          select jsonb_agg(r || jsonb_build_object('regime','ordinary','deductibleCents',r->'vatCents','withholdingCents',0,'surchargeCents',0))
          from jsonb_array_elements(l.vat_breakdown) r
        ),jsonb_build_array(jsonb_build_object('regime','ordinary','rate',l.vat_rate,
          'baseCents',l.amount_cents - trunc(l.amount_cents - l.amount_cents * 100 / (100 + l.vat_rate) + 0.5),
          'vatCents',trunc(l.amount_cents - l.amount_cents * 100 / (100 + l.vat_rate) + 0.5),
          'deductibleCents',trunc(l.amount_cents - l.amount_cents * 100 / (100 + l.vat_rate) + 0.5),
          'withholdingCents',0,'surchargeCents',0)))) = '[]'::jsonb
    ) into matches_historical;
    if not matches_historical then raise exception 'El gasto histórico no coincide en fecha, importe, IVA, proyecto e identidad' using errcode = '22023'; end if;
    if public.supplier_historical_review_required(p_tenant,existing_key,booked)
      and p_payload->>'reviewedHistoricExport' is distinct from 'true'
    then raise exception 'Ese gasto figura en una exportación anterior. Confirma la revisión del lote antes de vincularlo.' using errcode = '22023'; end if;
    ledger_key := existing_key;
  else
    insert into public.ledger_entries(tenant_id,kind,entry_date,concept,category,amount_cents,vat_rate,
      counterparty_name,counterparty_tax_id,document_number,estimate_id,supplier_fiscal)
    values(p_tenant,'expense',booked,description,category,(totals->>'grossCents')::bigint,0,
      coalesce(profile.legal_name,supplier.name),fiscal_id,invoice_number,project_key,
      totals || jsonb_build_object('rows',applied_rows,'taxPeriod',fiscal_period,'taxState',tax_state,'country',country))
    returning id into ledger_key;
  end if;
  -- Numbering uses a separate tenant-scoped lock without updating the tenant row.
  perform pg_advisory_xact_lock(hashtextextended('supplier-reception:' || p_tenant::text,0));
  select coalesce(max(reception_number),0) + 1 into registration_number from public.supplier_invoices where tenant_id = p_tenant;
  update public.supplier_invoices set
    status = 'registered',version = version + 1,supplier_id = supplier_key,supplier_name = coalesce(profile.legal_name,supplier.name),
    number = invoice_number,tax_id = fiscal_id,tax_country = country,document_type = selected_type,
    issue_date = issued,accounting_date = booked,concept = description,total_cents = payable,
    ledger_entry_id = ledger_key,reception_number = registration_number,
    original_path = object_path,original_sha256 = original_hash,original_name = file_name,
    draft = jsonb_build_object('registration',p_payload),
    details = jsonb_build_object('supplier',jsonb_build_object('legalName',coalesce(profile.legal_name,supplier.name),
      'taxId',fiscal_id,'country',country,'address',profile.billing_address,'accountingCode',profile.accounting_code),
      'recipient',jsonb_build_object('name',coalesce(company.legal_name,company.name),'taxId',company.tax_id,'address',company.address),
      'lines',invoice_lines,'currency','EUR','category',category,'operationDate',operated,'receivedDate',received,
      'taxPeriod',fiscal_period,'reviewedHistoricExport',coalesce((p_payload->>'reviewedHistoricExport')::boolean,false),'reason',p_payload->>'reason','cashBasis',coalesce((p_payload->>'cashBasis')::boolean,false),
      'capitalGood',coalesce((p_payload->>'capitalGood')::boolean,false),'source',p_payload->>'source'),
    fiscal = totals || jsonb_build_object('document',document_totals,'documentRows',document_rows,
      'adjustmentRows',applied_rows,'taxState',tax_state),
    registered_at = clock_timestamp(),registered_by = (select auth.uid())
  where id = p_id;
  insert into public.supplier_invoice_rectifications(tenant_id,invoice_id,original_id)
    select p_tenant,p_id,unnest(original_ids);
  insert into public.supplier_invoice_due_dates(tenant_id,invoice_id,due_date,amount_cents)
    select p_tenant,p_id,(value->>'date')::date,(value->>'amountCents')::bigint from jsonb_array_elements(terms);
  if object_path is not null then
    insert into public.supplier_invoice_documents(tenant_id,invoice_id,storage_path,name,sha256,role,mime_type,size_bytes,created_by)
    values (p_tenant,p_id,object_path,file_name,original_hash,'original',object_metadata->>'mimetype',
      (object_metadata->>'size')::integer,(select auth.uid())) on conflict(storage_path) do nothing;
  end if;
  return ledger_key;
end;
$$;
revoke all on function public.register_supplier_fiscal_invoice(uuid,uuid,integer,jsonb) from public, anon, authenticated;
grant execute on function public.register_supplier_fiscal_invoice(uuid,uuid,integer,jsonb) to authenticated;
