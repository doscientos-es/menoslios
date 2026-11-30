-- Manual access is not a payment, cannot be self-assigned, and never reaches Redsys.
alter table public.tenants add column platform_access_mode text;
alter table public.tenants add constraint tenants_platform_access_mode_check check (
  platform_access_mode is null or (
    platform_access_mode in ('test','courtesy','external')
    and case when platform_access_mode = 'external'
      then not is_complimentary and cancel_at_period_end and current_period_end is not null
      else is_complimentary end
  )
);

create table app_private.platform_company_provisioning (
  request_id uuid primary key,
  tenant_id uuid not null,
  actor_id uuid not null,
  mode text not null check (mode in ('test','courtesy','external')),
  created_at timestamptz not null default now()
);
alter table app_private.platform_company_provisioning enable row level security;
revoke all on app_private.platform_company_provisioning from public, anon, authenticated;

create function app_private.protect_platform_access_mode() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon','authenticated') and (
    (tg_op = 'INSERT' and new.platform_access_mode is not null) or
    (tg_op = 'UPDATE' and new.platform_access_mode is distinct from old.platform_access_mode)
  ) then
    raise exception 'El acceso manual solo se gestiona desde Superadmin.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger tenants_protect_platform_access_mode before insert or update on public.tenants
for each row execute function app_private.protect_platform_access_mode();

-- Keep the established onboarding gate for all non-manual records. A manual
-- external agreement expires immediately even if the billing cron is delayed.
create or replace function public.tenant_can_write(p_tenant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when t.platform_access_mode = 'external'
      then t.subscription_status = 'active' and t.current_period_end > now()
      else t.is_complimentary or (
        ((t.subscription_status = 'trialing' and t.trial_ends_at > now())
          or t.subscription_status in ('active','past_due'))
        and not exists (
          select 1 from app_private.company_onboarding o
          where o.tenant_id = t.id and o.booked_at is null
        )
      )
    end
    from public.tenants t where t.id = p_tenant
  ), false);
$$;

-- Defense in depth: external rows are excluded from scheduled renewals by
-- cancel_at_period_end. Even a direct reservation or method write takes the
-- same tenant lock as the courtesy grant and verifies the newly committed mode.
-- Keep historical methods intact; a new reference may not be added or rotated.
create function app_private.reject_unbillable_company() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_mode text; v_courtesy boolean;
begin
  select t.platform_access_mode,t.is_complimentary into v_mode,v_courtesy from public.tenants t
    where t.id = new.tenant_id for update;
  if v_mode = 'external' then
    raise exception 'La facturación de esta empresa se gestiona externamente.' using errcode = 'P0001';
  end if;
  if v_courtesy then
    raise exception 'La empresa tiene acceso de cortesía.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger billing_payments_no_manual before insert or update of tenant_id on public.billing_payments
for each row execute function app_private.reject_unbillable_company();
create trigger billing_methods_no_manual before insert or update of tenant_id,redsys_reference on public.billing_methods
for each row execute function app_private.reject_unbillable_company();

create function app_private.validate_manual_company_plan(
  p_mode text,p_plan text,p_period text,p_seats integer,p_until date,p_vat integer
) returns integer language plpgsql stable set search_path = '' as $$
declare v_net integer; v_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  if p_mode is null or p_mode not in ('test','courtesy','external') or p_plan is distinct from 'standard'
    or p_period is null or p_period not in ('month','year') or p_seats is null or p_seats not between 1 and 200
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

create function app_private.create_manual_company(
  p_request uuid,p_name text,p_owner_email text,p_mode text,p_plan text,p_period text,
  p_seats integer,p_until date,p_vat integer,p_modules text[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_owner uuid;
  v_tenant uuid;
  v_net integer;
  v_existing app_private.platform_company_provisioning%rowtype;
begin
  if v_actor is null or public.is_platform_superadmin() is not true then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  if p_request is null or p_name is null or char_length(btrim(p_name)) not between 1 and 120
    or p_owner_email is null or char_length(btrim(p_owner_email)) not between 3 and 254
    or btrim(p_owner_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or p_modules is null or cardinality(p_modules) > 20
  then raise exception 'Revisa el nombre, la cuenta administradora y los módulos.' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('manual-company:' || p_request::text,0));
  select * into v_existing from app_private.platform_company_provisioning where request_id = p_request;
  if found then
    if v_existing.actor_id is distinct from v_actor then
      raise exception 'No autorizado.' using errcode = '42501';
    end if;
    if not exists(select 1 from public.tenants where id = v_existing.tenant_id) then
      raise exception 'Esta solicitud ya se utilizó. Abre el formulario de nuevo.' using errcode = 'P0001';
    end if;
    return v_existing.tenant_id;
  end if;

  v_net := app_private.validate_manual_company_plan(p_mode,p_plan,p_period,p_seats,p_until,p_vat);
  if exists (
    select 1 from unnest(p_modules) as requested(code) where not exists (
      select 1 from public.billing_module_catalog c where c.code = requested.code and c.status = 'pilot'
    )
  ) then raise exception 'Hay módulos que no se pueden activar.' using errcode = '22023'; end if;
  -- Use an existing verified user; do not create auth accounts, invitations or CRM events.
  select (array_agg(u.id))[1] into v_owner from auth.users u
    join public.profiles p on p.id = u.id
    where lower(u.email) = lower(btrim(p_owner_email)) and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    having count(*) = 1;
  if v_owner is null then
    raise exception 'No se encuentra una cuenta activa con ese correo verificado.' using errcode = 'P0001';
  end if;

  insert into public.tenants(name,platform_access_mode,is_complimentary,plan,subscription_status,
    trial_ends_at,billing_interval,billing_seats,billing_net_cents,billing_vat_percent,billing_paid_vat_percent,
    cancel_at_period_end,current_period_end)
  values(btrim(p_name),p_mode,p_mode <> 'external',p_plan,'active',now(),p_period,p_seats,v_net,p_vat,p_vat,
    p_mode = 'external',(p_until + 1)::timestamp at time zone 'Europe/Madrid')
  returning id into v_tenant;

  insert into public.memberships(tenant_id,user_id,role) values(v_tenant,v_owner,'admin');
  insert into public.tenant_modules(tenant_id,module_code,enabled,gifted,updated_by)
    select distinct v_tenant,requested.code,false,true,v_actor from unnest(p_modules) as requested(code);
  insert into app_private.platform_company_provisioning(request_id,tenant_id,actor_id,mode)
    values(p_request,v_tenant,v_actor,p_mode);
  insert into public.billing_agreement_log(tenant_id,actor_id,scheduled_terms)
    values(v_tenant,v_actor,jsonb_build_object('plan',p_plan,'period',p_period,'seats',p_seats,'vat_percent',p_vat));
  return v_tenant;
end;
$$;

create function app_private.read_manual_company(p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or public.is_platform_superadmin() is not true then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  return (select jsonb_build_object('mode',t.platform_access_mode,'seats',t.billing_seats,
    'vat',t.billing_vat_percent,'updated_at',t.updated_at,'until',
    ((t.current_period_end at time zone 'Europe/Madrid')::date - 1)::text)
    from public.tenants t where t.id = p_tenant and t.platform_access_mode is not null);
end;
$$;

create function app_private.update_manual_company(
  p_tenant uuid,p_expected timestamptz,p_plan text,p_period text,p_seats integer,p_until date,p_vat integer
) returns void language plpgsql security definer set search_path = '' as $$
declare v_tenant public.tenants%rowtype; v_net integer; v_actor uuid := (select auth.uid());
begin
  if v_actor is null or public.is_platform_superadmin() is not true then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  select * into v_tenant from public.tenants where id = p_tenant for update;
  if not found or v_tenant.platform_access_mode is null then
    raise exception 'La empresa no tiene acceso gestionado manualmente.' using errcode = 'P0001';
  end if;
  if v_tenant.updated_at is distinct from p_expected then
    raise exception 'La empresa ha cambiado. Recarga la ficha antes de guardar.' using errcode = '40001';
  end if;
  if exists (select 1 from app_private.platform_archived_companies a
    where a.tenant_id = v_tenant.id and a.restored_at is null) then
    raise exception 'Restaura la empresa antes de cambiar su acuerdo.' using errcode = 'P0001';
  end if;
  v_net := app_private.validate_manual_company_plan(v_tenant.platform_access_mode,p_plan,p_period,p_seats,p_until,p_vat);
  perform app_private.billing_require_capacity(v_tenant.id,p_seats);
  update public.tenants set plan=p_plan,billing_interval=p_period,billing_seats=p_seats,
    billing_net_cents=v_net,billing_vat_percent=p_vat,billing_paid_vat_percent=p_vat,
    subscription_status=case when v_tenant.platform_access_mode = 'external' then 'active' else v_tenant.subscription_status end,
    current_period_end=case when v_tenant.platform_access_mode = 'external'
      then (p_until + 1)::timestamp at time zone 'Europe/Madrid' else v_tenant.current_period_end end,
    updated_at=clock_timestamp()
    where id = v_tenant.id;
  insert into public.billing_agreement_log(tenant_id,actor_id,previous_terms,scheduled_terms) values
    (v_tenant.id,v_actor,
      jsonb_build_object('plan',v_tenant.plan,'period',v_tenant.billing_interval,
        'seats',v_tenant.billing_seats,'vat_percent',v_tenant.billing_vat_percent,'period_end',v_tenant.current_period_end),
      jsonb_build_object('plan',p_plan,'period',p_period,'seats',p_seats,'vat_percent',p_vat,'period_end',
        case when v_tenant.platform_access_mode = 'external'
          then (p_until + 1)::timestamp at time zone 'Europe/Madrid' else v_tenant.current_period_end end));
end;
$$;

create function public.superadmin_create_manual_company(
  p_request uuid,p_name text,p_owner_email text,p_mode text,p_plan text,p_period text,
  p_seats integer,p_until date,p_vat integer,p_modules text[]
) returns uuid language sql security invoker set search_path = ''
begin atomic
  select app_private.create_manual_company(p_request,p_name,p_owner_email,p_mode,p_plan,p_period,p_seats,p_until,p_vat,p_modules);
end;
create function public.superadmin_manual_company(p_tenant uuid) returns jsonb
language sql stable security invoker set search_path = ''
begin atomic
  select app_private.read_manual_company(p_tenant);
end;
create function public.superadmin_update_manual_company(
  p_tenant uuid,p_expected timestamptz,p_plan text,p_period text,p_seats integer,p_until date,p_vat integer
) returns void language sql security invoker set search_path = ''
begin atomic
  select app_private.update_manual_company(p_tenant,p_expected,p_plan,p_period,p_seats,p_until,p_vat);
end;

revoke all on function app_private.protect_platform_access_mode(),app_private.reject_unbillable_company(),
  app_private.validate_manual_company_plan(text,text,text,integer,date,integer),
  app_private.create_manual_company(uuid,text,text,text,text,text,integer,date,integer,text[]),
  app_private.read_manual_company(uuid),
  app_private.update_manual_company(uuid,timestamptz,text,text,integer,date,integer),
  public.superadmin_create_manual_company(uuid,text,text,text,text,text,integer,date,integer,text[]),
  public.superadmin_manual_company(uuid),
  public.superadmin_update_manual_company(uuid,timestamptz,text,text,integer,date,integer)
from public, anon, authenticated;
grant execute on function app_private.create_manual_company(uuid,text,text,text,text,text,integer,date,integer,text[]),
  app_private.read_manual_company(uuid),app_private.update_manual_company(uuid,timestamptz,text,text,integer,date,integer),
  public.superadmin_create_manual_company(uuid,text,text,text,text,text,integer,date,integer,text[]),
  public.superadmin_manual_company(uuid),public.superadmin_update_manual_company(uuid,timestamptz,text,text,integer,date,integer)
to authenticated;

create or replace function app_private.platform_company_directory_v2(
  p_search text, p_offset integer, p_status text, p_period text, p_sort text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_needle text := lower(btrim(coalesce(p_search, '')));
begin
  if public.is_platform_superadmin() is not true then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_offset is null or p_offset < 0 or length(v_needle) > 120
    or (p_status is not null and p_status not in ('active','attention','courtesy','without_plan','canceled','paused','archived'))
    or (p_period is not null and p_period not in ('month','year','none'))
    or p_sort is null or p_sort not in ('name','newest','renewal') then
    raise exception 'Filtros no válidos' using errcode = '22023';
  end if;
  return (
    with matching as (
      select t.id, t.name, t.plan, t.subscription_status, t.billing_interval,
        t.current_period_end, t.is_complimentary, t.created_at, a.archived_at,
        t.cancel_at_period_end,t.platform_access_mode,
        app_private.platform_managed_company_bucket(t.subscription_status,
          t.is_complimentary, t.current_period_end,
          case when t.platform_access_mode = 'external' then a.tenant_id is not null else t.cancel_at_period_end end,
          a.tenant_id is not null) as billing_bucket
      from public.tenants t
      left join app_private.platform_archived_companies a on a.tenant_id = t.id and a.restored_at is null
      where (v_needle = '' or strpos(lower(t.name), v_needle) > 0 or t.id::text = v_needle)
        and (p_period is null or t.billing_interval = p_period
          or (p_period = 'none' and t.billing_interval is null))
    ), counts as (
      select m.billing_bucket, count(*) as n from matching m
      where m.billing_bucket <> 'archived' group by m.billing_bucket
      union all
      select 'archived', count(*) from matching m where m.archived_at is not null having count(*) > 0
    ), page as (
      select m.*,
        row_number() over (order by
          case when p_sort = 'newest' then m.created_at end desc nulls last,
          case when p_sort = 'renewal' then m.current_period_end end asc nulls last,
          lower(m.name), m.id) as position
      from matching m
      where (p_status is null and m.billing_bucket <> 'archived')
        or (p_status = 'archived' and m.archived_at is not null)
        or (p_status <> 'archived' and m.billing_bucket = p_status)
      order by position
      limit 51 offset p_offset
    ), projected as (
      select p.*,
        (select count(*) from public.memberships m where m.tenant_id = p.id) as member_count,
        exists (select from public.billing_payments b where b.tenant_id = p.id and b.status = 'pending') as has_pending_payment,
        (p.archived_at is null and not p.is_complimentary and p.platform_access_mode is distinct from 'external' and p.subscription_status in ('active','past_due')
          and not p.cancel_at_period_end and p.billing_interval in ('month','year')) as pausable,
        (p.archived_at is null and not p.is_complimentary and p.platform_access_mode is distinct from 'external' and p.subscription_status = 'active'
          and p.cancel_at_period_end and p.billing_interval in ('month','year') and p.current_period_end > now()) as resumable
      from page p
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(p) - 'position' order by p.position) from projected p), '[]'::jsonb),
      'counts', coalesce((select jsonb_object_agg(c.billing_bucket, c.n) from counts c), '{}'::jsonb),
      'total', coalesce((select sum(c.n) from counts c where
        (p_status is null and c.billing_bucket <> 'archived') or c.billing_bucket = p_status), 0)
    )
  );
end;
$$;

-- Grant courtesy only when no unresolved or still-current paid agreement exists.
-- Lock the same tenant row used by payment reservation/settlement. We do not
-- alter amounts, settlements, invoices, scheduled terms or the original plan.
create function app_private.grant_company_courtesy(p_tenant uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant public.tenants%rowtype; v_actor uuid := (select auth.uid());
begin
  if v_actor is null or public.is_platform_superadmin() is not true then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  select * into v_tenant from public.tenants where id = p_tenant for update;
  if not found then
    raise exception 'No se encuentra la empresa.' using errcode = 'P0001';
  end if;
  if v_tenant.is_complimentary then return; end if;
  if v_tenant.platform_access_mode is not null or exists(
    select 1 from app_private.platform_archived_companies a
    where a.tenant_id = p_tenant and a.restored_at is null
  ) then
    raise exception 'La empresa tiene un acceso externo o está archivada. Revisa su ficha antes de cambiar el acceso.' using errcode = 'P0001';
  end if;
  if exists(select 1 from public.billing_payments where tenant_id = p_tenant and status = 'pending') then
    raise exception 'Hay un pago en curso. Comprueba su estado en Pagos y espera a que el banco lo confirme o lo rechace.' using errcode = 'P0001';
  end if;
  if v_tenant.subscription_status = 'past_due' then
    raise exception 'Hay un cobro fallido pendiente. Revisa el cobro en Pagos antes de conceder la cortesía.' using errcode = 'P0001';
  end if;
  if v_tenant.subscription_status = 'active' and not v_tenant.cancel_at_period_end then
    raise exception 'Primero pausa la renovación en el listado de Empresas. La cortesía no cancela una suscripción activa.' using errcode = 'P0001';
  end if;
  if v_tenant.current_period_end > now()
    or (v_tenant.subscription_status = 'active' and v_tenant.current_period_end is null) then
    raise exception 'Hay un periodo activo. Concede la cortesía cuando termine, sin cambiar el acuerdo actual.' using errcode = 'P0001';
  end if;
  update public.tenants set is_complimentary=true,platform_access_mode='courtesy',updated_at=clock_timestamp()
    where id = p_tenant;
  insert into public.billing_agreement_log(tenant_id,actor_id,previous_terms,scheduled_terms)
    values(p_tenant,v_actor,'{"access_mode":"automatic"}'::jsonb,'{"access_mode":"courtesy"}'::jsonb);
end;
$$;
create function public.superadmin_grant_company_courtesy(p_tenant uuid) returns void
language sql security invoker set search_path = ''
begin atomic
  select app_private.grant_company_courtesy(p_tenant);
end;
revoke all on function app_private.grant_company_courtesy(uuid),public.superadmin_grant_company_courtesy(uuid)
  from public,anon,authenticated;
grant execute on function app_private.grant_company_courtesy(uuid),public.superadmin_grant_company_courtesy(uuid)
  to authenticated;

create or replace function app_private.platform_safe_agreement(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select nullif(coalesce((select jsonb_object_agg(key,value) from jsonb_each(
    case when jsonb_typeof(p)='object' then p else '{}'::jsonb end
  ) where (key in ('seats','net_cents','base_net_cents','fixed_net_cents','vat_percent') and jsonb_typeof(value)='number')
    or (key='plan' and value #>> '{}' in ('trial','standard','solo','team','business','scale'))
    or (key='period' and value #>> '{}' in ('month','year'))
    or (key='price_source' and value #>> '{}' in ('fixed','catalog'))
  or (key='access_mode' and value #>> '{}' in ('automatic','courtesy'))
  ), '{}'::jsonb), '{}'::jsonb);
$$;
notify pgrst, 'reload schema';
