-- Explicit civil-day plans. Existing timed entries remain timed, including midnight ones.
alter table public.work_orders
  add column planned_all_day boolean not null default false,
  add constraint work_orders_all_day_bounds check (
    not planned_all_day or (
      planned_start_at is not null
      and (planned_start_at at time zone 'UTC')::time = '00:00'
      and (planned_end_at is null or (planned_end_at at time zone 'UTC')::time = '00:00')
    )
  );

create index work_orders_all_day_calendar_idx
  on public.work_orders(tenant_id, planned_start_at)
  where planned_all_day and status not in ('canceled', 'completed');

create function public.plan_work_order_v2(
  p_tenant_id uuid, p_work_order_id uuid, p_expected_updated_at timestamptz,
  p_responsible_user_id uuid, p_planned_start_at timestamptz,
  p_planned_end_at timestamptz, p_description text, p_operation_id uuid, p_work_team_id uuid,
  p_planned_all_day boolean, p_legacy_plan boolean default false
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  target public.work_orders%rowtype;
  prior public.work_order_events%rowtype;
  selected_team public.work_teams%rowtype;
  requested jsonb;
  result_version timestamptz;
  clean_description text := btrim(coalesce(p_description, ''));
begin
  if p_tenant_id is null or p_work_order_id is null or p_expected_updated_at is null
    or p_operation_id is null or p_planned_all_day is null
    or (p_planned_all_day and (p_planned_start_at is null
      or (p_planned_start_at at time zone 'UTC')::time <> '00:00'
      or (p_planned_end_at at time zone 'UTC')::time <> '00:00'))
    or char_length(clean_description) > 4000
    or (p_planned_start_at is not null and p_planned_end_at is not null
      and p_planned_end_at < p_planned_start_at) then
    raise exception 'Datos de planificación inválidos' using errcode = '22023';
  end if;
  if (select auth.uid()) is null or not public.has_role(
    p_tenant_id, array['owner', 'admin', 'editor']::public.app_role[]
  ) then
    raise exception 'No tienes permiso para planificar trabajos' using errcode = '42501';
  end if;
  requested := jsonb_build_object('responsible_user_id', p_responsible_user_id,
    'planned_start_at', p_planned_start_at, 'planned_end_at', p_planned_end_at,
    'description', clean_description, 'work_team_id', p_work_team_id,
    'planned_all_day', p_planned_all_day);
  select * into target from public.work_orders
    where id = p_work_order_id and tenant_id = p_tenant_id for update;
  if not found then raise exception 'Trabajo no encontrado' using errcode = 'P0002'; end if;
  select * into prior from public.work_order_events where operation_id = p_operation_id;
  if found then
    if prior.tenant_id <> p_tenant_id or prior.work_order_id <> p_work_order_id
      or prior.kind <> 'plan_changed' or not (
        (jsonb_build_object('planned_all_day', false, 'work_team_id', null) || (prior.payload->'after')) = requested
      ) then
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
  if p_legacy_plan and target.planned_all_day then
    raise exception 'Esta planificación de día completo requiere recargar la app'
      using errcode = 'P0409';
  end if;
  if target.status in ('completed', 'canceled') then
    raise exception 'No se puede planificar un trabajo cerrado' using errcode = 'P0409';
  end if;
  if p_responsible_user_id is not null and not exists (
    select 1 from public.memberships where tenant_id = p_tenant_id and user_id = p_responsible_user_id
  ) then
    raise exception 'La persona responsable no pertenece a la empresa' using errcode = 'P0409';
  end if;
  if p_work_team_id is not null then
    select * into selected_team from public.work_teams
      where id = p_work_team_id and tenant_id = p_tenant_id for share;
    if not found then raise exception 'Equipo no encontrado' using errcode = 'P0002'; end if;
    if p_work_team_id is distinct from target.work_team_id and (
      selected_team.archived_at is not null or not exists (
        select 1 from public.work_team_members where team_id = p_work_team_id
      )
    ) then
      raise exception 'Elige un equipo activo con al menos una persona' using errcode = 'P0409';
    end if;
  end if;
  update public.work_orders set responsible_user_id = p_responsible_user_id,
    planned_start_at = p_planned_start_at, planned_end_at = p_planned_end_at,
    description = clean_description, work_team_id = p_work_team_id,
    planned_all_day = p_planned_all_day
    where id = target.id returning updated_at into result_version;
  insert into public.work_order_events(operation_id, tenant_id, work_order_id, kind, payload, actor_id)
    values (p_operation_id, p_tenant_id, p_work_order_id, 'plan_changed', jsonb_build_object(
      'before', jsonb_build_object('responsible_user_id', target.responsible_user_id,
        'planned_start_at', target.planned_start_at, 'planned_end_at', target.planned_end_at,
        'description', target.description, 'work_team_id', target.work_team_id,
        'planned_all_day', target.planned_all_day),
      'after', requested, 'updated_at', result_version), (select auth.uid()));
  return result_version;
end;
$$;
revoke all on function public.plan_work_order_v2(uuid, uuid, timestamptz, uuid, timestamptz, timestamptz, text, uuid, uuid, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.plan_work_order_v2(uuid, uuid, timestamptz, uuid, timestamptz, timestamptz, text, uuid, uuid, boolean, boolean)
  to authenticated;

-- Keep the existing RPC for old tabs and deployed clients. Legacy edits cannot replace an all-day plan.
create or replace function public.plan_work_order(
  p_tenant_id uuid, p_work_order_id uuid, p_expected_updated_at timestamptz,
  p_responsible_user_id uuid, p_planned_start_at timestamptz,
  p_planned_end_at timestamptz, p_description text, p_operation_id uuid, p_work_team_id uuid
) returns timestamptz
language sql security invoker set search_path = '' as $$
  select public.plan_work_order_v2(
    p_tenant_id, p_work_order_id, p_expected_updated_at, p_responsible_user_id,
    p_planned_start_at, p_planned_end_at, p_description, p_operation_id, p_work_team_id, false, true
  );
$$;
