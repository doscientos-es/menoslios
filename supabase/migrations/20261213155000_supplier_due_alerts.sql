create table public.supplier_due_preferences (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  days integer not null check (days in (0,7,15,30,60,90)),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
alter table public.supplier_due_preferences enable row level security;
revoke all on public.supplier_due_preferences from public, anon, authenticated;
grant select on public.supplier_due_preferences to authenticated;
create policy supplier_due_preferences_read on public.supplier_due_preferences for select to authenticated using (
  public.has_role(tenant_id,array['owner','admin']::public.app_role[])
);
create function public.save_supplier_due_preferences(p_tenant uuid,p_days integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_supplier_invoice_write(p_tenant);
  insert into public.supplier_due_preferences(tenant_id,days,updated_by) values(p_tenant,p_days,(select auth.uid()))
    on conflict(tenant_id) do update set days = excluded.days,updated_by = excluded.updated_by,updated_at = clock_timestamp();
end;
$$;
create function public.list_supplier_due_alerts(p_tenant uuid)
returns table(invoice_id uuid,number text,supplier text,due_date date,pending_cents bigint)
language sql stable security invoker set search_path = '' as $$
  select i.id,i.number,i.supplier_name,d.due_date,d.pending_cents
  from public.supplier_due_preferences p
  join public.supplier_due_balances d on d.tenant_id = p.tenant_id
  join public.supplier_invoices i on i.tenant_id = p.tenant_id and i.id = d.invoice_id
  where p.tenant_id = p_tenant and p.days > 0 and d.pending_cents > 0
    and d.due_date <= (current_timestamp at time zone 'Europe/Madrid')::date + p.days
  order by d.due_date,d.id limit 100;
$$;
revoke all on function public.save_supplier_due_preferences(uuid,integer),public.list_supplier_due_alerts(uuid) from public,anon,authenticated;
grant execute on function public.save_supplier_due_preferences(uuid,integer),public.list_supplier_due_alerts(uuid) to authenticated;

create function public.supplier_invoice_indicators(p_tenant uuid,p_period text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'deductible',coalesce((
      select sum(case
        when i.fiscal is null then coalesce((select sum((t->>'vatCents')::bigint) from jsonb_array_elements(i.vat_breakdown) t),0)
        when i.fiscal->>'taxState' = 'recorded' then (i.fiscal->>'deductibleCents')::bigint
        else 0 end)
      from public.supplier_invoices i where i.tenant_id = p_tenant and i.status = 'registered'
        and coalesce(i.details->>'taxPeriod',to_char(i.accounting_date,'YYYY-MM')) = p_period
    ),0),
    'review', (select count(*) from public.supplier_invoices i where i.tenant_id = p_tenant and i.status = 'draft'
      and exists (select 1 from public.supplier_invoice_ocr_jobs j where j.tenant_id = p_tenant and j.invoice_id = i.id
        and j.status in ('failed','succeeded')))
  );
$$;
revoke all on function public.supplier_invoice_indicators(uuid,text) from public,anon,authenticated;
grant execute on function public.supplier_invoice_indicators(uuid,text) to authenticated;
