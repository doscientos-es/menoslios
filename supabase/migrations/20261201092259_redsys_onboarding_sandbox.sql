-- A sandbox checkout belongs to an unfinished onboarding, not to the billing ledger.
-- Keep at most one attempt per company. Never write invoices, references or access rights.
alter table app_private.company_onboarding
  add column sandbox_order text,
  add column sandbox_amount_cents integer check (sandbox_amount_cents > 0),
  add column sandbox_status text check (sandbox_status in ('pending', 'succeeded', 'failed')),
  add column sandbox_expires_at timestamptz;
create unique index company_onboarding_sandbox_order
  on app_private.company_onboarding(sandbox_order) where sandbox_order is not null;

create function app_private.redsys_test_company(p_tenant uuid, p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from app_private.company_onboarding o
    join public.tenants t on t.id = o.tenant_id
    join public.memberships m on m.tenant_id = t.id and m.user_id = o.owner_id
    join public.platform_superadmins a on a.user_id = m.user_id
    where t.id = p_tenant and m.user_id = p_actor and m.role = 'admin'
      and o.booked_at is null and not t.is_complimentary
      and t.subscription_status not in ('active','past_due')
      and t.next_plan is null and t.billing_fixed_net_cents is null
      and not exists(select 1 from public.tenant_modules tm where tm.tenant_id = t.id and tm.gifted)
      and not exists(select 1 from public.billing_payments p
        where p.tenant_id = t.id and p.status in ('pending','succeeded'))
  );
$$;
revoke all on function app_private.redsys_test_company(uuid,uuid) from public, anon, authenticated;

create function public.redsys_onboarding_test_status(p_tenant uuid, p_actor uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when app_private.redsys_test_company(p_tenant,p_actor) then coalesce((
    select case when sandbox_status = 'pending' and sandbox_expires_at <= now() then 'expired' else sandbox_status end
    from app_private.company_onboarding where tenant_id = p_tenant
  ),'ready') end;
$$;

create function public.reserve_redsys_onboarding_test(
  p_tenant uuid, p_actor uuid, p_order text, p_period text, p_seats integer,
  p_expected_total integer, p_modules text[]
) returns integer language plpgsql security definer set search_path = '' as $$
declare v_vat integer; v_base integer; v_modules integer; v_total integer;
begin
  -- Authorize before taking a lock, and re-check eligibility after acquiring it.
  if not app_private.redsys_test_company(p_tenant,p_actor) then
    raise exception 'La prueba de pago requiere una empresa nueva a tu nombre.' using errcode = '42501';
  end if;
  select billing_vat_percent into v_vat from public.tenants where id = p_tenant for update;
  if not app_private.redsys_test_company(p_tenant,p_actor) then
    raise exception 'La prueba de pago requiere una empresa nueva a tu nombre.' using errcode = '42501';
  end if;
  if p_order is null or p_order !~ '^\d{4}[A-F0-9]{8}$'
    or p_period is null or p_period not in ('month','year')
    or p_seats is null or p_seats not between 1 and 1000
    or p_modules is null or cardinality(p_modules) > 3
    or exists(select 1 from unnest(p_modules) x(code)
      where x.code is null or x.code not in ('workers','procurement','ai')
        or not exists(select 1 from public.billing_module_catalog c where c.code=x.code and c.status='pilot')) then
    raise exception 'Revisa los módulos, el período y las plazas.' using errcode = '22023';
  end if;
  v_base := public.billing_catalog_net('standard',p_seats,p_period);
  select coalesce(sum(case p_period when 'month' then monthly_cents else yearly_cents end),0)
    into v_modules from public.billing_module_catalog where code = any(p_modules) and status = 'pilot';
  v_total := round((v_base+v_modules)::numeric * (100+v_vat)/100);
  if p_expected_total is null or v_total is null or v_total <= 0 or v_total <> p_expected_total then
    raise exception 'El precio ha cambiado. Revisa el resumen antes de volver a probar.' using errcode = 'P0001';
  end if;
  update app_private.company_onboarding
    set sandbox_order = p_order, sandbox_amount_cents = v_total,
        sandbox_status = 'pending', sandbox_expires_at = now() + interval '15 minutes'
    where tenant_id = p_tenant and (sandbox_status is distinct from 'pending' or sandbox_expires_at <= now());
  if not found then
    raise exception 'Ya hay un pago de prueba pendiente. Espera la confirmación de Redsys.' using errcode = 'P0001';
  end if;
  return v_total;
end;
$$;

create function public.confirm_redsys_onboarding_test(
  p_order text, p_amount integer, p_success boolean
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_success is null then return false; end if;
  update app_private.company_onboarding
    set sandbox_status = case when p_success then 'succeeded' else 'failed' end
    where sandbox_order = p_order and sandbox_amount_cents = p_amount
      and sandbox_status = 'pending' and sandbox_expires_at > now();
  return found;
end;
$$;

revoke all on function public.redsys_onboarding_test_status(uuid,uuid),
  public.reserve_redsys_onboarding_test(uuid,uuid,text,text,integer,integer,text[]),
  public.confirm_redsys_onboarding_test(text,integer,boolean) from public, anon, authenticated;
grant execute on function public.redsys_onboarding_test_status(uuid,uuid),
  public.reserve_redsys_onboarding_test(uuid,uuid,text,text,integer,integer,text[]),
  public.confirm_redsys_onboarding_test(text,integer,boolean) to service_role;
notify pgrst, 'reload schema';
