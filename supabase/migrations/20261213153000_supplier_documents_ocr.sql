alter table public.supplier_invoice_documents drop constraint supplier_invoice_documents_role_check;
alter table public.supplier_invoice_documents add constraint supplier_invoice_documents_role_check
  check (role in ('original','attachment','customs','delivery','payment'));
alter table public.supplier_invoice_documents add column payment_id uuid;
alter table public.supplier_invoice_documents add foreign key(payment_id,tenant_id) references public.supplier_payments(id,tenant_id);
alter table public.supplier_invoice_documents add check ((role = 'payment') = (payment_id is not null));

drop policy supplier_originals_read on storage.objects;
create policy supplier_originals_read on storage.objects for select to authenticated using (
  bucket_id = 'supplier-invoice-originals' and exists (
    select 1 from public.supplier_invoices i
    where storage.foldername(name) = array[i.tenant_id::text,i.id::text]
      and public.has_role(i.tenant_id,array['owner','admin']::public.app_role[])
      and (i.status = 'draft' or (i.status = 'registered' and (name = i.original_path or exists (
        select 1 from public.supplier_invoice_documents d
        where d.tenant_id = i.tenant_id and d.invoice_id = i.id and d.storage_path = objects.name and d.role <> 'original'
      ))))
  )
);
drop policy supplier_originals_insert on storage.objects;
create policy supplier_originals_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'supplier-invoice-originals' and exists (
    select 1 from public.supplier_invoices i
    where storage.foldername(name) = array[i.tenant_id::text,i.id::text]
      and storage.filename(name) ~ '^[0-9a-f]{64}[.](pdf|jpg|png|webp)$'
      and i.status in ('draft','registered')
      and public.has_role(i.tenant_id,array['owner','admin']::public.app_role[])
      and public.tenant_can_write(i.tenant_id)
  )
);

create function public.save_supplier_invoice_document(p_tenant uuid,p_invoice uuid,p_document jsonb,p_role text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  invoice_status text;
  object_path text := p_document->>'path';
  file_name text := p_document->>'name';
  hash text := p_document->>'hash';
  metadata jsonb;
  document_key uuid;
  linked_payment uuid := (p_document->>'paymentId')::uuid;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  select status into invoice_status from public.supplier_invoices
    where tenant_id = p_tenant and id = p_invoice for update;
  if not found or invoice_status = 'discarded'
     or not coalesce(p_role in ('original','attachment','customs','delivery','payment'),false)
     or (p_role = 'original' and invoice_status <> 'draft')
     or not coalesce(hash ~ '^[0-9a-f]{64}$' and char_length(file_name) between 1 and 240
      and storage.foldername(object_path) = array[p_tenant::text,p_invoice::text]
      and storage.filename(object_path) ~ ('^' || hash || '[.](pdf|jpg|png|webp)$'),false)
  then raise exception 'Documento inválido o factura no disponible' using errcode = '22023'; end if;
  select o.metadata into metadata from storage.objects o where o.bucket_id = 'supplier-invoice-originals' and o.name = object_path;
  if not found or not coalesce((metadata->>'size')::integer between 1 and 6291456
    and metadata->>'mimetype' in ('application/pdf','image/jpeg','image/png','image/webp'),false)
  then raise exception 'El documento no está disponible' using errcode = '22023'; end if;
  if (p_role = 'payment') <> (linked_payment is not null) or (linked_payment is not null and not exists(
    select 1 from public.supplier_payment_applications a
    join public.supplier_invoice_due_dates d on d.id = a.due_id and d.tenant_id = a.tenant_id
    where a.tenant_id = p_tenant and a.payment_id = linked_payment and d.invoice_id = p_invoice
  )) then raise exception 'El justificante debe corresponder a un pago aplicado a esta factura' using errcode = '22023'; end if;
  insert into public.supplier_invoice_documents(tenant_id,invoice_id,storage_path,name,sha256,role,mime_type,size_bytes,created_by,payment_id)
  values(p_tenant,p_invoice,object_path,file_name,hash,p_role,metadata->>'mimetype',(metadata->>'size')::integer,(select auth.uid()),linked_payment)
  on conflict (storage_path) do nothing returning id into document_key;
  if document_key is null then
    select id into document_key from public.supplier_invoice_documents where tenant_id = p_tenant
      and invoice_id = p_invoice and storage_path = object_path and role = p_role and payment_id is not distinct from linked_payment;
    if document_key is null then raise exception 'Este archivo ya está registrado con otra función' using errcode = '23505'; end if;
  end if;
  return document_key;
end;
$$;
revoke all on function public.save_supplier_invoice_document(uuid,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.save_supplier_invoice_document(uuid,uuid,jsonb,text) to authenticated;

create table public.supplier_invoice_ocr_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  invoice_id uuid not null,
  document_id uuid not null unique references public.supplier_invoice_documents(id),
  requested_by uuid not null,
  status text not null default 'queued' check (status in ('queued','processing','succeeded','failed')),
  attempt_count integer not null default 0,
  available_at timestamptz not null default now(),
  lease uuid,
  lease_until timestamptz,
  provider text,
  model text,
  result jsonb,
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (invoice_id,tenant_id) references public.supplier_invoices(id,tenant_id)
);
create index supplier_invoice_ocr_queue on public.supplier_invoice_ocr_jobs(available_at,id) where status in ('queued','processing');
create index supplier_invoice_ocr_invoice on public.supplier_invoice_ocr_jobs(tenant_id,invoice_id,created_at desc);
alter table public.supplier_invoice_ocr_jobs enable row level security;
revoke all on public.supplier_invoice_ocr_jobs from public, anon, authenticated;
grant select on public.supplier_invoice_ocr_jobs to authenticated;
create policy supplier_ocr_read on public.supplier_invoice_ocr_jobs for select to authenticated
  using(public.has_role(tenant_id,array['owner','admin']::public.app_role[]));

create function public.enqueue_supplier_invoice_ocr(p_tenant uuid,p_invoice uuid,p_document jsonb,p_retry boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare job_id uuid; document_key uuid;
begin
  perform public.require_supplier_invoice_write(p_tenant);
  perform pg_advisory_xact_lock(hashtextextended('supplier-ocr:' || p_tenant::text,0));
  document_key := public.save_supplier_invoice_document(p_tenant,p_invoice,p_document,'original');
  if (select size_bytes from public.supplier_invoice_documents where id = document_key) > 2000000 then
    raise exception 'La lectura con IA admite documentos de hasta 2 MB' using errcode = '22023';
  end if;
  if (select count(*) from public.supplier_invoice_ocr_jobs where tenant_id = p_tenant and status in ('queued','processing')) >= 20
    and not exists(select 1 from public.supplier_invoice_ocr_jobs where document_id = document_key)
  then raise exception 'La empresa ya tiene 20 documentos esperando lectura' using errcode = '22023'; end if;
  insert into public.supplier_invoice_ocr_jobs(tenant_id,invoice_id,document_id,requested_by)
  values(p_tenant,p_invoice,document_key,(select auth.uid())) on conflict(document_id) do nothing
  returning id into job_id;
  if job_id is not null then return job_id; end if;
  if p_retry then
    update public.supplier_invoice_ocr_jobs set status = 'queued',available_at = clock_timestamp(),
      requested_by = (select auth.uid()),finished_at = null,last_error = null
    where document_id = document_key and status = 'failed' and attempt_count < 3
    returning id into job_id;
    if job_id is null then raise exception 'El documento no se puede reintentar ahora' using errcode = 'P0409'; end if;
    return job_id;
  end if;
  return (select id from public.supplier_invoice_ocr_jobs where document_id = document_key);
end;
$$;
revoke all on function public.enqueue_supplier_invoice_ocr(uuid,uuid,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.enqueue_supplier_invoice_ocr(uuid,uuid,jsonb,boolean) to authenticated;

create function public.claim_supplier_invoice_ocr() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare job public.supplier_invoice_ocr_jobs%rowtype;
begin
  update public.supplier_invoice_ocr_jobs j set status = 'failed',finished_at = now(),lease = null,lease_until = null,last_error = 'attempts'
  where j.status = 'processing' and j.lease_until < now() and j.attempt_count >= 3;
  update public.supplier_invoice_ocr_jobs j set status = 'failed',finished_at = now(),last_error = 'closed'
  where j.status = 'queued' and exists(select 1 from public.supplier_invoices i where i.id = j.invoice_id and i.status <> 'draft');
  select j.* into job from public.supplier_invoice_ocr_jobs j
  join public.supplier_invoices i on i.id = j.invoice_id and i.tenant_id = j.tenant_id
  where i.status = 'draft' and j.attempt_count < 3 and j.available_at <= now()
    and (j.status = 'queued' or (j.status = 'processing' and j.lease_until < now()))
  order by j.available_at,j.id for update of j skip locked limit 1;
  if not found then return null; end if;
  update public.supplier_invoice_ocr_jobs set status = 'processing',attempt_count = attempt_count + 1,
    lease = gen_random_uuid(),lease_until = now() + interval '3 minutes' where id = job.id returning * into job;
  return to_jsonb(job) || (select jsonb_build_object('path',d.storage_path,'mimeType',d.mime_type,'hash',d.sha256)
    from public.supplier_invoice_documents d where d.id = job.document_id and d.tenant_id = job.tenant_id);
end;
$$;

create function public.finish_supplier_invoice_ocr(p_job uuid,p_lease uuid,p_provider text,p_model text,p_output jsonb,p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.supplier_invoice_ocr_jobs set status = case when p_output is null then 'failed' else 'succeeded' end,
    provider = p_provider, model = p_model, result = p_output,last_error = p_error,finished_at = now(),lease = null,lease_until = null
  where id = p_job and lease = p_lease and status = 'processing' and lease_until > now();
  return found;
end;
$$;
revoke all on function public.claim_supplier_invoice_ocr(),public.finish_supplier_invoice_ocr(uuid,uuid,text,text,jsonb,text)
  from public,anon,authenticated;
grant execute on function public.claim_supplier_invoice_ocr(),public.finish_supplier_invoice_ocr(uuid,uuid,text,text,jsonb,text)
  to service_role;
