-- Ordinary subscription invoices are opt-in. Existing reservations keep their original issuer path.
alter table app_private.platform_invoice_issuer add column ordinary_enabled boolean not null default false;
alter table app_private.subscription_invoice_handoffs
  add column ordinary_issuer jsonb,
  add column ordinary_number text unique,
  add column ordinary_issue_date date,
  add constraint subscription_ordinary_document_check check (
    (ordinary_number is null and ordinary_issue_date is null)
    or (ordinary_number is not null and ordinary_issue_date is not null and ordinary_issuer is not null)
  );

create index subscription_ordinary_issued_date_idx
  on app_private.subscription_invoice_handoffs (ordinary_issue_date, ordinary_number)
  where ordinary_number is not null;

create table app_private.subscription_ordinary_counters (
  issue_year integer primary key,
  last_number integer not null check (last_number > 0)
);
alter table app_private.subscription_ordinary_counters enable row level security;
revoke all on app_private.subscription_ordinary_counters from public, anon, authenticated;

alter table public.billing_payments drop constraint billing_payments_invoice_status_check;
alter table public.billing_payments add constraint billing_payments_invoice_status_check check (
  invoice_status in ('pending', 'retrying', 'fiscal_pending', 'fiscal_review', 'invoice_review',
                     'email_pending', 'email_review', 'sent', 'issued')
);

create function public.ordinary_subscription_mode() returns text
language sql stable security definer set search_path = '' as $$
  select case when ordinary_enabled is not true then 'legacy'
    when profile->>'series' = 'ML-ORD' then 'ready' else 'unconfigured' end
  from app_private.platform_invoice_issuer where singleton;
$$;

-- Serialize changes to the issuer switch with the first/renewal/retry reservation.
-- A request must never take the legacy branch after skipping its fiscal preflight.
create function app_private.require_subscription_invoice_mode(p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from app_private.platform_invoice_issuer where singleton for share;
  if p_mode is null or p_mode not in ('legacy','ready')
    or public.ordinary_subscription_mode() is distinct from p_mode then
    raise exception 'La configuración de facturación ha cambiado. Vuelve a intentarlo. No se ha iniciado ningún cobro.'
      using errcode = '22023';
  end if;
end;
$$;

create function public.reserve_subscription_payment_in_mode(
  p_tenant uuid,p_recipient jsonb,p_order text,p_actor uuid,p_action text,
  p_plan text,p_period text,p_seats integer,p_expected_total integer,p_invoice_mode text
) returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_subscription_invoice_mode(p_invoice_mode);
  return public.reserve_subscription_invoice_payment(
    p_tenant,p_recipient,p_order,p_actor,p_action,p_plan,p_period,p_seats,p_expected_total
  );
end;
$$;

create function public.reserve_onboarding_payment_in_mode(
  p_tenant uuid,p_recipient jsonb,p_order text,p_actor uuid,p_period text,
  p_seats integer,p_expected_total integer,p_modules text[],p_invoice_mode text
) returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_subscription_invoice_mode(p_invoice_mode);
  return public.reserve_onboarding_payment(
    p_tenant,p_recipient,p_order,p_actor,p_period,p_seats,p_expected_total,p_modules
  );
end;
$$;

create or replace function app_private.capture_subscription_invoice_recipient() returns trigger
language plpgsql security definer set search_path = '' as $$
declare issuer_snapshot jsonb; enabled boolean;
begin
  if current_setting('app.abaco_invoice_reservation', true) is distinct from new.merchant_order then
    return new;
  end if;
  select ordinary_enabled, profile into strict enabled, issuer_snapshot
    from app_private.platform_invoice_issuer where singleton;
  if enabled and (issuer_snapshot->>'series') is distinct from 'ML-ORD' then
    raise exception 'La serie de facturas de Menos Líos no está configurada. No se ha iniciado ningún cobro.'
      using errcode = '22023';
  end if;
  insert into app_private.subscription_invoice_handoffs(payment_id, recipient, ordinary_issuer)
  select new.id, to_jsonb(profile) - 'tenant_id' - 'declared_territory',
         case when enabled then issuer_snapshot - 'corrective_series' end
    from public.subscription_billing_profiles profile where profile.tenant_id = new.tenant_id;
  return new;
end;
$$;

-- The legacy worker cannot claim an order reserved for ordinary issuance, even after rollback.
create or replace function public.claim_subscription_invoice_handoff()
returns table (payment_id uuid, lease_id uuid, payload jsonb)
language sql security definer set search_path = '' as $$
  update app_private.subscription_invoice_handoffs h
     set lease_id = gen_random_uuid(), lease_until = now() + interval '5 minutes', attempts = attempts + 1
   where h.payment_id = (
     select q.payment_id from app_private.subscription_invoice_handoffs q
     where q.payload is not null and q.completed_at is null and q.next_attempt_at <= now()
       and q.ordinary_issuer is null and (q.lease_until is null or q.lease_until < now())
     order by q.next_attempt_at, q.payment_id limit 1 for update skip locked)
  returning h.payment_id, h.lease_id, h.payload;
$$;

-- Allocation and visibility are committed together. Rollback never burns a number.
-- Deliberately allowed for existing ordinary reservations after disabling new ordinary reservations.
create function public.issue_next_ordinary_subscription_invoice() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  job app_private.subscription_invoice_handoffs;
  issue_date date;
  issue_year integer;
  next_number integer;
  full_number text;
begin
  -- Date the invoice only after claiming the issuer's chronological number stream.
  perform pg_advisory_xact_lock(hashtextextended('menoslios-ordinary-invoice', 0));
  select q.* into job
    from app_private.subscription_invoice_handoffs q
    join public.billing_payments p on p.id = q.payment_id
    where q.ordinary_issuer is not null and q.payload is not null and q.completed_at is null
      and p.status = 'succeeded' and p.invoice_number is null
    order by p.settled_at, q.payment_id limit 1 for update of q skip locked;
  if not found then return false; end if;

  issue_date := (clock_timestamp() at time zone 'Europe/Madrid')::date;
  issue_year := extract(year from issue_date)::integer;
  insert into app_private.subscription_ordinary_counters(issue_year, last_number)
    values (issue_year, 1)
    on conflict on constraint subscription_ordinary_counters_pkey do update
      set last_number = app_private.subscription_ordinary_counters.last_number + 1
    returning last_number into next_number;
  full_number := 'ML-ORD-' || issue_year || '-' ||
    lpad(next_number::text, greatest(length(next_number::text), 6), '0');

  update app_private.subscription_invoice_handoffs
    set ordinary_number = full_number, ordinary_issue_date = issue_date, completed_at = now()
    where payment_id = job.payment_id;
  update public.billing_payments
    set invoice_number = full_number, invoice_status = 'issued'
    where id = job.payment_id and invoice_number is null;
  if not found then raise exception 'La factura ya fue procesada'; end if;
  return true;
end;
$$;

create function app_private.ordinary_subscription_document(p_row app_private.subscription_invoice_handoffs)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'number', p_row.ordinary_number, 'issueDate', p_row.ordinary_issue_date,
    'type', 'ordinary', 'issuer', p_row.ordinary_issuer,
    'recipient', (p_row.payload->'recipient') - 'email',
    'paidAt', p_row.payload->'paidAt', 'startsAt', p_row.payload->'startsAt',
    'endsAt', p_row.payload->'endsAt', 'interval', p_row.payload->'interval',
    'concept', case p_row.payload->>'interval' when 'year' then 'Suscripción anual a Menos Líos'
      else 'Suscripción mensual a Menos Líos' end,
    'originalNetCents', p_row.payload->'referralDiscount'->'originalNetCents',
    'netCents', p_row.payload->'netCents', 'vatPercent', p_row.payload->'vatPercent',
    'totalCents', p_row.payload->'totalCents',
    'vatCents', (p_row.payload->>'totalCents')::integer - (p_row.payload->>'netCents')::integer
  );
$$;

create function public.read_ordinary_subscription_invoice(p_payment uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app_private.ordinary_subscription_document(q)
  from app_private.subscription_invoice_handoffs q
  join public.billing_payments p on p.id = q.payment_id
  where q.payment_id = p_payment and q.ordinary_number is not null and (select auth.uid()) is not null
    and (public.is_platform_superadmin()
      or public.has_role(p.tenant_id, array['owner','admin']::public.app_role[]));
$$;

create function public.export_ordinary_subscription_invoices(p_start date, p_end date, p_after text default null)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or public.is_platform_superadmin() is not true then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_start >= p_end or p_end - p_start > 92 then
    raise exception 'Trimestre no válido' using errcode = '22023';
  end if;
  return query select app_private.ordinary_subscription_document(q)
    from app_private.subscription_invoice_handoffs q
    where q.ordinary_issue_date >= p_start and q.ordinary_issue_date < p_end
      and (p_after is null or q.ordinary_number > p_after)
    order by q.ordinary_number limit 100;
end;
$$;

revoke all on function public.ordinary_subscription_mode(), public.issue_next_ordinary_subscription_invoice()
  from public, anon, authenticated;
grant execute on function public.ordinary_subscription_mode(), public.issue_next_ordinary_subscription_invoice()
  to service_role;
revoke all on function app_private.require_subscription_invoice_mode(text)
  from public, anon, authenticated;
revoke all on function public.reserve_subscription_payment_in_mode(uuid,jsonb,text,uuid,text,text,text,integer,integer,text),
  public.reserve_onboarding_payment_in_mode(uuid,jsonb,text,uuid,text,integer,integer,text[],text)
  from public, anon, authenticated;
grant execute on function public.reserve_subscription_payment_in_mode(uuid,jsonb,text,uuid,text,text,text,integer,integer,text),
  public.reserve_onboarding_payment_in_mode(uuid,jsonb,text,uuid,text,integer,integer,text[],text)
  to service_role;
revoke all on function app_private.ordinary_subscription_document(app_private.subscription_invoice_handoffs)
  from public, anon, authenticated;
revoke all on function public.read_ordinary_subscription_invoice(uuid),
  public.export_ordinary_subscription_invoices(date,date,text) from public, anon, authenticated;
grant execute on function public.read_ordinary_subscription_invoice(uuid),
  public.export_ordinary_subscription_invoices(date,date,text) to authenticated;

notify pgrst, 'reload schema';
