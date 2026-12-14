-- Capture the operational client address only for new standalone visits without a centre.
-- This does not backfill historical visits, copy billing data or create service locations.
alter table public.service_visits add column service_address_snapshot text;

create function public.snapshot_standalone_visit_address()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.location_id is null and new.work_order_id is null and new.contract_id is null then
    select nullif(btrim(c.address), '') into new.service_address_snapshot
      from public.clients c
      where c.id = new.client_id and c.tenant_id = new.tenant_id and c.archived_at is null;
  else
    new.service_address_snapshot := null;
  end if;
  return new;
end;
$$;
revoke all on function public.snapshot_standalone_visit_address() from public, anon, authenticated;
create trigger service_visits_snapshot_standalone_address
  before insert on public.service_visits
  for each row execute function public.snapshot_standalone_visit_address();

-- Preserve existing functions' grants, role checks and assigned-visit scope.
create or replace function public.list_office_visits(
  p_tenant_id uuid, p_from date, p_to date,
  p_assigned_user_id uuid, p_page integer
) returns table (
  id uuid, title text, client_name text, location_name text,
  address text, timezone text, assigned_user_id uuid, assigned_user_name text,
  scheduled_start_at timestamptz, scheduled_end_at timestamptz,
  status text, priority text, notes text, updated_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.has_role(
    p_tenant_id, array['owner', 'admin', 'editor']::public.app_role[]
  ) then
    raise exception 'No tienes permiso para consultar la agenda' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from
     or p_to > p_from + 31 or p_page is null
     or p_page not between 0 and 10000 then
    raise exception 'Rango de agenda inválido' using errcode = '22023';
  end if;
  return query
    select v.id, v.title, c.name, coalesce(l.name, ''),
      case when v.location_id is null then coalesce(v.service_address_snapshot, '')
           else coalesce(l.address, '') end, coalesce(l.timezone, 'Europe/Madrid'),
      v.assigned_user_id,
      coalesce(nullif(p.full_name, ''), p.email, ''),
      v.scheduled_start_at, v.scheduled_end_at,
      v.status, v.priority, v.notes, v.updated_at
    from public.service_visits v
    join public.clients c on c.id = v.client_id and c.tenant_id = v.tenant_id
    left join public.service_locations l
      on l.id = v.location_id and l.tenant_id = v.tenant_id
    left join public.profiles p on p.id = v.assigned_user_id
    where v.tenant_id = p_tenant_id
      and (p_assigned_user_id is null
        or v.assigned_user_id = p_assigned_user_id)
      and (v.scheduled_start_at at time zone
        coalesce(l.timezone, 'Europe/Madrid'))::date between p_from and p_to
    order by v.scheduled_start_at, v.id
    limit 50 offset p_page * 50;
end;
$$;

create or replace function public.my_assigned_visits(
  p_tenant_id uuid, p_from date, p_to date
) returns table (
  id uuid, title text, client_name text, location_name text,
  address text, timezone text, scheduled_start_at timestamptz,
  scheduled_end_at timestamptz, status text, priority text,
  notes text, updated_at timestamptz, work_team_id uuid
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.has_role(
    p_tenant_id, array['technician', 'user']::public.app_role[]
  ) then
    raise exception 'No tienes permiso para consultar la jornada' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from
     or p_to > p_from + 31 then
    raise exception 'Rango de agenda inválido' using errcode = '22023';
  end if;
  return query
    select v.id, v.title, c.name, coalesce(l.name, ''),
      case when v.location_id is null then coalesce(v.service_address_snapshot, '')
           else coalesce(l.address, '') end, coalesce(l.timezone, 'Europe/Madrid'),
      v.scheduled_start_at, v.scheduled_end_at,
      v.status, v.priority, v.notes, v.updated_at, v.work_team_id
    from public.service_visits v
    join public.clients c on c.id = v.client_id and c.tenant_id = v.tenant_id
    left join public.service_locations l
      on l.id = v.location_id and l.tenant_id = v.tenant_id
    where v.tenant_id = p_tenant_id
      and (
        v.assigned_user_id = (select auth.uid())
        or (v.assigned_user_id is null and v.work_team_id is not null and exists (
          select 1 from public.work_team_members tm
          where tm.tenant_id = v.tenant_id
            and tm.team_id = v.work_team_id
            and tm.user_id = (select auth.uid())
        ))
      )
      and (v.scheduled_start_at at time zone
        coalesce(l.timezone, 'Europe/Madrid'))::date between p_from and p_to
      and v.status <> 'canceled'
    order by v.scheduled_start_at, v.id;
end;
$$;
