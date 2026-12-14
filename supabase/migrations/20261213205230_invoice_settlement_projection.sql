-- DEV-195 · Un solo criterio de cobro en base de datos.
-- `status` conserva el estado documental; el saldo y el estado de cobro se derivan
-- de importe cobrado y correo aceptado, igual que `invoiceFromRow` en la aplicación.
alter table public.invoices
  add column outstanding_cents bigint
    generated always as (greatest(total_cents - paid_cents, 0)) stored,
  add column settlement_status text
    generated always as (
      case
        when total_cents > 0 and paid_cents >= total_cents then 'paid'
        when email_accepted_at is not null then 'sent'
        else 'issued'
      end
    ) stored;

alter table public.invoices
  add constraint invoices_settlement_status_check
  check (settlement_status in ('issued', 'sent', 'paid'));

create index invoices_tenant_outstanding_due_idx
  on public.invoices (tenant_id, due_date)
  where outstanding_cents > 0;
