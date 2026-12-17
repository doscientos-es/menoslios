create table public.supplier_accounting_exports (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  start_on date not null,
  end_before date not null,
  version integer not null default 2,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  storage_path text unique,
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  ready_at timestamptz,
  unique (id,tenant_id),
  check (end_before - start_on between 1 and 366)
);
create index supplier_accounting_exports_period on public.supplier_accounting_exports(tenant_id,start_on,end_before,created_at desc);
alter table public.supplier_accounting_exports enable row level security;
revoke all on public.supplier_accounting_exports from public, anon, authenticated;
grant select on public.supplier_accounting_exports to authenticated;
create policy supplier_accounting_exports_read on public.supplier_accounting_exports for select to authenticated
  using(public.has_role(tenant_id,array['owner','admin']::public.app_role[]));

create table public.supplier_accounting_export_items (
  tenant_id uuid not null,
  batch_id uuid not null,
  invoice_id uuid not null,
  invoice_version integer not null,
  original_sha256 text,
  primary key (batch_id,invoice_id),
  foreign key(batch_id,tenant_id) references public.supplier_accounting_exports(id,tenant_id),
  foreign key(invoice_id,tenant_id) references public.supplier_invoices(id,tenant_id)
);
create index supplier_accounting_export_items_invoice on public.supplier_accounting_export_items(tenant_id,invoice_id);
alter table public.supplier_accounting_export_items enable row level security;
revoke all on public.supplier_accounting_export_items from public, anon, authenticated;
grant select on public.supplier_accounting_export_items to authenticated;
create policy supplier_accounting_export_items_read on public.supplier_accounting_export_items for select to authenticated
  using(public.has_role(tenant_id,array['owner','admin']::public.app_role[]));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('supplier-accounting-exports','supplier-accounting-exports',false,25165824,array['application/zip']);
create policy supplier_accounting_export_objects_read on storage.objects for select to authenticated using (
  bucket_id = 'supplier-accounting-exports' and exists (
    select 1 from public.supplier_accounting_exports e where storage.foldername(name) = array[e.tenant_id::text,e.id::text]
      and public.has_role(e.tenant_id,array['owner','admin']::public.app_role[])
      and (e.ready_at is null or e.storage_path = name)
  )
);
create policy supplier_accounting_export_objects_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'supplier-accounting-exports' and exists (
    select 1 from public.supplier_accounting_exports e where storage.foldername(name) = array[e.tenant_id::text,e.id::text]
      and storage.filename(name) ~ '^[0-9a-f]{64}[.]zip$' and e.ready_at is null
      and public.has_role(e.tenant_id,array['owner','admin']::public.app_role[])
      and public.tenant_can_write(e.tenant_id)
  )
);

create function public.capture_supplier_accounting_snapshot(p_tenant uuid,p_start date,p_end date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare base jsonb;
begin
  base := public.supplier_invoice_export(p_tenant,p_start,p_end);
  return base || jsonb_build_object(
    'issuer',(select jsonb_build_object('name',coalesce(t.legal_name,t.name),'taxId',t.tax_id,'address',t.address)
      from public.tenants t where t.id = p_tenant),
    'issued', (select coalesce(jsonb_agg(to_jsonb(i) order by i.issued_at,i.id),'[]'::jsonb)
      from public.invoices i where i.tenant_id = p_tenant
        and i.issued_at >= p_start and i.issued_at < p_end),
    'documents',(select coalesce(jsonb_agg(to_jsonb(d) - 'created_by' order by d.invoice_id,d.id),'[]'::jsonb)
      from public.supplier_invoice_documents d join public.supplier_invoices i on i.id = d.invoice_id and i.tenant_id = d.tenant_id
      where d.tenant_id = p_tenant and i.status = 'registered' and i.accounting_date >= p_start and i.accounting_date < p_end
        and (d.role <> 'original' or d.storage_path = i.original_path)),
    'rectifications',(select coalesce(jsonb_agg(jsonb_build_object('id',r.invoice_id,'original',r.original_id,'number',original.number)
        order by r.invoice_id,r.original_id),'[]'::jsonb)
      from public.supplier_invoice_rectifications r
      join public.supplier_invoices i on i.id = r.invoice_id and i.tenant_id = r.tenant_id
      join public.supplier_invoices original on original.id = r.original_id and original.tenant_id = r.tenant_id
      where r.tenant_id = p_tenant and i.accounting_date >= p_start and i.accounting_date < p_end),
    'movements',(select coalesce(jsonb_agg(to_jsonb(m) - 'created_by' order by m.effective_on,m.id),'[]'::jsonb)
      from public.supplier_balance_movements m where m.tenant_id = p_tenant and m.effective_on >= p_start and m.effective_on < p_end),
    'payments',(select coalesce(jsonb_agg((to_jsonb(p) - 'created_by' - 'applications') ||
        jsonb_build_object('reversal',to_jsonb(r) - 'created_by') order by p.paid_on,p.id),'[]'::jsonb)
      from public.supplier_payments p left join public.supplier_payment_reversals r on r.payment_id = p.id and r.tenant_id = p.tenant_id
      where p.tenant_id = p_tenant and (p.paid_on >= p_start and p.paid_on < p_end
        or r.created_at >= p_start and r.created_at < p_end)),
    'otherTax',(select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'rate',l.vat_rate,'vat',l.vat_breakdown)),'[]'::jsonb)
      from public.ledger_entries l where l.tenant_id = p_tenant and l.kind = 'expense'
        and l.entry_date >= p_start and l.entry_date < p_end
        and not exists(select 1 from public.supplier_invoices i where i.ledger_entry_id = l.id)),
    'taxPeriod',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'fiscal',i.fiscal,'taxes',i.vat_breakdown) order by i.id),'[]'::jsonb)
      from public.supplier_invoices i where i.tenant_id = p_tenant and i.status = 'registered'
        and coalesce(i.details->>'taxPeriod',to_char(i.accounting_date,'YYYY-MM')) >= to_char(p_start,'YYYY-MM')
        and coalesce(i.details->>'taxPeriod',to_char(i.accounting_date,'YYYY-MM')) < to_char(p_end,'YYYY-MM'))
  );
end;
$$;
revoke all on function public.capture_supplier_accounting_snapshot(uuid,date,date) from public,anon,authenticated;

create function public.prepare_supplier_accounting_export(p_tenant uuid,p_batch uuid,p_start date,p_end date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare batch public.supplier_accounting_exports%rowtype;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  if p_batch is null or not coalesce(p_end - p_start between 1 and 366,false)
    or extract(day from p_start) <> 1 or extract(day from p_end) <> 1 then
    raise exception 'Selecciona meses completos de un periodo de hasta un año' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('supplier-export:' || p_batch::text,0));
  select * into batch from public.supplier_accounting_exports where id = p_batch;
  if found then
    if row(batch.tenant_id,batch.start_on,batch.end_before) is distinct from row(p_tenant,p_start,p_end) then
      raise exception 'Identificador de exportación reutilizado' using errcode = '23505';
    end if;
    return batch.snapshot;
  end if;
  insert into public.supplier_accounting_exports(id,tenant_id,start_on,end_before,snapshot,created_by)
  values(p_batch,p_tenant,p_start,p_end,public.capture_supplier_accounting_snapshot(p_tenant,p_start,p_end),(select auth.uid()))
  returning * into batch;
  insert into public.supplier_accounting_export_items(tenant_id,batch_id,invoice_id,invoice_version,original_sha256)
    select p_tenant,p_batch,(row->>'id')::uuid,(row->>'version')::integer,row->>'original_sha256'
    from jsonb_array_elements(batch.snapshot->'invoices') row;
  return batch.snapshot;
end;
$$;

create function public.finish_supplier_accounting_export(p_tenant uuid,p_batch uuid,p_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare batch public.supplier_accounting_exports%rowtype;
declare object_path text := p_tenant::text || '/' || p_batch::text || '/' || p_hash || '.zip';
begin
  perform public.require_supplier_invoice_write(p_tenant);
  select * into batch from public.supplier_accounting_exports where tenant_id = p_tenant and id = p_batch for update;
  if not found or not coalesce(p_hash ~ '^[0-9a-f]{64}$',false) or not exists (
    select 1 from storage.objects where bucket_id = 'supplier-accounting-exports' and name = object_path
  ) then raise exception 'Archivo de exportación no disponible' using errcode = '22023'; end if;
  if batch.ready_at is not null then
    if batch.sha256 = p_hash then return batch.storage_path; end if;
    raise exception 'El lote ya se cerró con otro archivo' using errcode = 'P0409';
  end if;
  update public.supplier_accounting_exports set ready_at = clock_timestamp(),sha256 = p_hash,storage_path = object_path where id = p_batch;
  return object_path;
end;
$$;

revoke all on function public.prepare_supplier_accounting_export(uuid,uuid,date,date),public.finish_supplier_accounting_export(uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.prepare_supplier_accounting_export(uuid,uuid,date,date),public.finish_supplier_accounting_export(uuid,uuid,text)
  to authenticated;

create or replace view public.supplier_invoice_list with (security_invoker = true) as
select i.*, d.pending_cents,d.next_due_date,
  case when i.total_cents < 0 then (
    select c.available_cents from public.supplier_credits_available c
    where c.id = i.id and c.tenant_id = i.tenant_id and c.source = 'credit'
  ) end as credit_cents,
  l.estimate_id as project_id,
  case when batch.id is null then 'new'
    when coalesce(item.invoice_version,0) < i.version or exists (
      select 1 from public.supplier_invoice_rectifications r
      join public.supplier_invoices adjustment on adjustment.id = r.invoice_id and adjustment.tenant_id = r.tenant_id
      where r.original_id = i.id and r.tenant_id = i.tenant_id and adjustment.registered_at > batch.created_at
    ) or exists (select 1 from public.supplier_invoice_documents doc where doc.invoice_id = i.id
      and doc.tenant_id = i.tenant_id and doc.created_at > batch.created_at)
    then 'changed' else 'exported' end as export_state
from public.supplier_invoices i
left join public.ledger_entries l on l.id = i.ledger_entry_id and l.tenant_id = i.tenant_id
left join lateral (
  select coalesce(sum(b.pending_cents),0)::bigint pending_cents,min(b.due_date) filter(where b.pending_cents > 0) next_due_date
  from public.supplier_due_balances b where b.invoice_id = i.id and b.tenant_id = i.tenant_id
) d on i.status = 'registered'
left join lateral (
  select e.id,e.created_at from public.supplier_accounting_exports e where e.tenant_id = i.tenant_id
    and e.ready_at is not null and i.accounting_date >= e.start_on and i.accounting_date < e.end_before
  order by e.created_at desc,e.id desc limit 1
) batch on i.status = 'registered'
left join public.supplier_accounting_export_items item on item.batch_id = batch.id and item.invoice_id = i.id and item.tenant_id = i.tenant_id;

create function public.supplier_historical_review_required(p_tenant uuid,p_entry uuid,p_booked date)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists(select 1 from public.supplier_accounting_exports e where e.tenant_id = p_tenant
    and e.ready_at is not null and p_booked >= e.start_on and p_booked < e.end_before
    and e.snapshot->'expenses' @> jsonb_build_array(jsonb_build_object('id',p_entry)));
$$;
revoke all on function public.supplier_historical_review_required(uuid,uuid,date) from public,anon,authenticated;
