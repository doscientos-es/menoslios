-- Expand contractual capacity without editing existing quantities, catalogue rates,
-- payment snapshots or the fallback limit for legacy rows with no stored seats.
-- Keep the existing standard/enterprise catalogue anchors and all other checks.
alter table public.tenants
  drop constraint tenants_billing_seats_check,
  add constraint tenants_billing_seats_check check (billing_seats between 1 and 1000),
  drop constraint tenants_next_billing_seats_check,
  add constraint tenants_next_billing_seats_check check (next_billing_seats between 1 and 1000);
alter table public.billing_payments
  drop constraint billing_payments_seats_check,
  add constraint billing_payments_seats_check check (seats between 1 and 1000);
alter table public.billing_catalog
  drop constraint billing_catalog_seats_check,
  add constraint billing_catalog_seats_check check (seats between 1 and 1000);

-- CREATE OR REPLACE keeps existing function permissions and callers.
create or replace function public.billing_catalog_net(p_plan text, p_seats integer, p_period text)
returns integer language sql stable set search_path = '' as $$
  select case p_period
    when 'month' then c.monthly_cents + case c.plan
      when 'standard' then c.seat_monthly_cents * (p_seats - 1)
      when 'scale' then c.seat_monthly_cents * p_seats else 0 end
    when 'year' then c.yearly_cents + case c.plan
      when 'standard' then c.seat_monthly_cents * (p_seats - 1) * 12
      when 'scale' then c.seat_monthly_cents * p_seats * 10 else 0 end
  end
  from public.billing_catalog c
  where c.plan = p_plan
    and c.seats = case c.plan when 'scale' then 16 when 'standard' then 1 else p_seats end
    and (c.plan <> 'scale' or p_seats between 16 and 1000)
    and (c.plan <> 'standard' or p_seats between 1 and 1000)
    and p_period in ('month', 'year');
$$;

create or replace function public.reserve_onboarding_payment(
  p_tenant uuid, p_recipient jsonb, p_order text, p_actor uuid,
  p_period text, p_seats integer, p_expected_total integer, p_modules text[]
) returns integer language plpgsql security definer set search_path = '' as $$
declare t public.tenants; v_plan text := 'standard';
begin
  select * into strict t from public.tenants where id = p_tenant for update;
  if not exists(select 1 from app_private.company_onboarding o
      join public.memberships m on m.tenant_id = o.tenant_id and m.user_id = o.owner_id
      where o.tenant_id = p_tenant and o.owner_id = p_actor and o.booked_at is null
      and m.role = 'admin') then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if t.subscription_status in ('active','past_due') or t.is_complimentary then
    raise exception 'La empresa no admite este alta. Contacta con Menoslios.' using errcode = 'P0001';
  end if;
  if t.next_plan is not null then
    if t.next_billing_managed is not true or t.next_interval is distinct from p_period
      or t.next_billing_seats is distinct from p_seats then
      raise exception 'Las condiciones pactadas han cambiado. Revisa el plan antes de pagar.' using errcode = 'P0001';
    end if;
    v_plan := t.next_plan;
  elsif t.billing_fixed_net_cents is not null then
    raise exception 'No hay un plan asignado para la cuota pactada.' using errcode = 'P0001';
  end if;
  if p_modules is null or cardinality(p_modules) > 3 or p_seats is null or p_seats not between 1 and 1000
    or p_period is null or p_period not in ('month','year') or p_expected_total is null
    or exists(select 1 from unnest(p_modules) x(code)
       where x.code is null or x.code not in ('workers','procurement','ai')
         or not exists(select 1 from public.billing_module_catalog c where c.code = x.code and c.status = 'pilot')) then
    raise exception 'Selección no válida. Revisa los módulos y las plazas.' using errcode = '22023';
  end if;
  if exists(select 1 from public.billing_payments where tenant_id = p_tenant and status = 'pending') then
    raise exception 'Hay un pago pendiente de verificar. No repitas el pago.' using errcode = 'P0001';
  end if;
  update public.tenant_modules m set next_enabled = case when m.enabled then false else null end,
    updated_at = now(), updated_by = p_actor
    where m.tenant_id = p_tenant and not m.gifted;
  insert into public.tenant_modules(tenant_id,module_code,enabled,next_enabled,monthly_cents,yearly_cents,updated_by)
    select p_tenant,c.code,false,true,c.monthly_cents,c.yearly_cents,p_actor
    from public.billing_module_catalog c where c.code = any(p_modules) and c.status = 'pilot'
    on conflict(tenant_id,module_code) do update set next_enabled = true,
      monthly_cents = excluded.monthly_cents, yearly_cents = excluded.yearly_cents,
      updated_at = now(), updated_by = excluded.updated_by
    where not public.tenant_modules.gifted;
  return public.reserve_subscription_invoice_payment(
    p_tenant,p_recipient,p_order,p_actor,'checkout',v_plan,p_period,p_seats,p_expected_total);
end;
$$;

create or replace function app_private.validate_manual_company_plan(
  p_mode text,p_plan text,p_period text,p_seats integer,p_until date,p_vat integer
) returns integer language plpgsql stable set search_path = '' as $$
declare v_net integer; v_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  if p_mode is null or p_mode not in ('test','courtesy','external') or p_plan is distinct from 'standard'
    or p_period is null or p_period not in ('month','year') or p_seats is null or p_seats not between 1 and 1000
    or p_vat is null or p_vat not in (0,21)
    or (p_mode = 'external' and (p_until is null or p_until < v_today or p_until > v_today + 3660))
    or (p_mode <> 'external' and p_until is not null)
  then raise exception 'Revisa el plan, las plazas y la fecha de acceso.' using errcode = '22023'; end if;
  v_net := public.billing_catalog_net(p_plan,p_seats,p_period);
  if v_net is null then
    raise exception 'Ese plan no admite el número de plazas seleccionado.' using errcode = '22023';
  end if;
  return v_net;
end;
$$;

notify pgrst, 'reload schema';
