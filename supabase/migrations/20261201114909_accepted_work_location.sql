-- Accepted estimate work needs an explicit service location before visits can be scheduled.
create function public.set_work_order_service_location(
  p_tenant_id uuid,
  p_work_order_id uuid,
  p_expected_updated_at timestamptz,
  p_location_id uuid,
  p_operation_id uuid
) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  target public.work_orders%rowtype;
  place public.service_locations%rowtype;
  prior public.work_order_events%rowtype;
  result_version timestamptz;
begin
  if p_tenant_id is null or p_work_order_id is null or p_expected_updated_at is null
     or p_location_id is null or p_operation_id is null then
    raise exception 'Datos de ubicación inválidos' using errcode = '22023';
  end if;
  if (select auth.uid()) is null or not public.has_role(
    p_tenant_id, array['owner', 'admin', 'editor']::public.app_role[]
  ) then
    raise exception 'No tienes permiso para planificar trabajos' using errcode = '42501';
  end if;

  select * into target from public.work_orders
  where id = p_work_order_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'Trabajo no encontrado' using errcode = 'P0002'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_operation_id::text, 0)
  );
  select * into prior from public.work_order_events where operation_id = p_operation_id;
  if found then
    if prior.tenant_id <> p_tenant_id or prior.work_order_id <> p_work_order_id
       or prior.kind <> 'plan_changed'
       or prior.payload #>> '{after,location_id}' is distinct from p_location_id::text then
      raise exception 'La clave de operación ya se utilizó con otros datos' using errcode = '23505';
    end if;
    return (prior.payload->>'updated_at')::timestamptz;
  end if;
  if not public.tenant_can_write(p_tenant_id) then
    raise exception 'La empresa no puede planificar trabajos' using errcode = 'P0402';
  end if;
  if target.updated_at <> p_expected_updated_at then
    raise exception 'El trabajo cambió en otra sesión; recarga la ficha' using errcode = 'P0409';
  end if;
  if target.status in ('in_progress', 'completed', 'canceled') then
    raise exception 'No se puede cambiar el centro de un trabajo iniciado o cerrado'
      using errcode = 'P0409';
  end if;
  select * into place from public.service_locations
  where id = p_location_id and tenant_id = p_tenant_id and client_id = target.client_id
    and active and kind in ('service', 'both');
  if not found then raise exception 'Elige un centro de servicio activo del cliente'
    using errcode = 'P0409'; end if;
  if target.asset_id is not null and not exists (
    select 1 from public.service_assets a
    where a.id = target.asset_id and a.tenant_id = p_tenant_id and a.location_id = p_location_id
  ) then
    raise exception 'El activo del trabajo pertenece a otro centro' using errcode = 'P0409';
  end if;
  if exists (
    select 1 from public.service_visits v
    where v.tenant_id = p_tenant_id and v.work_order_id = target.id
      and v.status <> 'canceled' and v.location_id is distinct from p_location_id
  ) then
    raise exception 'El trabajo ya tiene visitas en otro centro; revisa la agenda antes de cambiarlo'
      using errcode = 'P0409';
  end if;
  if target.location_id = p_location_id then return target.updated_at; end if;

  update public.work_orders set location_id = p_location_id
  where id = target.id returning updated_at into result_version;
  insert into public.work_order_events (
    operation_id, tenant_id, work_order_id, kind, payload, actor_id
  ) values (
    p_operation_id, p_tenant_id, target.id, 'plan_changed',
    jsonb_build_object(
      'before', jsonb_build_object('location_id', target.location_id),
      'after', jsonb_build_object('location_id', p_location_id),
      'updated_at', result_version
    ),
    (select auth.uid())
  );
  return result_version;
end;
$$;

revoke all on function public.set_work_order_service_location(uuid, uuid, timestamptz, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.set_work_order_service_location(uuid, uuid, timestamptz, uuid, uuid)
  to authenticated;
