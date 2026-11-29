-- One row per open group, never a raw request/event log.
create table app_private.platform_open_incidents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  area text not null check (area in (
    'ai_chat', 'ai_suggestion', 'customer_portal', 'intervention_intake',
    'public_pricing', 'visit_report_pdf', 'visit_report_worker', 'stripe_connect'
  )),
  http_status smallint not null check (http_status between 500 and 599),
  reason text not null check (reason in (
    'missing_runtime_url_and_secret', 'missing_runtime_url', 'missing_runtime_secret',
    'missing_runtime_images', 'invalid_runtime_url', 'invalid_runtime_app_origin',
    'upstream_http', 'upstream_timeout', 'upstream_transport', 'upstream_payload',
    'photo_quota', 'photo_processing_unavailable', 'provider_limit', 'ai_unavailable',
    'worker_unexpected', 'server_failure'
  )),
  upstream_status smallint not null default 0 check (upstream_status = 0 or upstream_status between 300 and 599),
  last_reference uuid not null,
  occurrences bigint not null default 1,
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  unique nulls not distinct (tenant_id, area, http_status, reason, upstream_status)
);
alter table app_private.platform_open_incidents enable row level security;
revoke all on app_private.platform_open_incidents from public, anon, authenticated, service_role;
create index platform_open_incidents_latest on app_private.platform_open_incidents(last_seen_at desc, id desc);

create function public.platform_record_open_incident(
  p_tenant uuid, p_area text, p_status smallint, p_reason text,
  p_upstream_status smallint, p_reference uuid
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_seen timestamptz := clock_timestamp();
begin
  -- Only the verified reporter can supply a company; an FK prevents phantom companies.
  -- Fast path for repeated failures; the lock is only for new groups.
  update app_private.platform_open_incidents i
      set occurrences = i.occurrences + 1,
          last_reference = case when v_seen >= i.last_seen_at then p_reference else i.last_reference end,
          last_seen_at = greatest(v_seen, i.last_seen_at)
    where i.tenant_id is not distinct from p_tenant and i.area = p_area and i.http_status = p_status
      and i.reason = p_reason and i.upstream_status = p_upstream_status;
  if found then return true; end if;

  perform pg_catalog.pg_advisory_xact_lock(29417, 91);
  -- Existing groups must keep counting even if the inbox has hit its hard cap.
  if (select count(*) from app_private.platform_open_incidents) >= 5000 and not exists (
    select 1 from app_private.platform_open_incidents i
      where i.tenant_id is not distinct from p_tenant and i.area = p_area and i.http_status = p_status
        and i.reason = p_reason and i.upstream_status = p_upstream_status
  ) then
    return false;
  end if;
  insert into app_private.platform_open_incidents as i
    (tenant_id, area, http_status, reason, upstream_status, last_reference, first_seen_at, last_seen_at)
  values (p_tenant, p_area, p_status, p_reason, p_upstream_status, p_reference, v_seen, v_seen)
  on conflict (tenant_id, area, http_status, reason, upstream_status) do update
    set occurrences = i.occurrences + 1,
        first_seen_at = least(excluded.first_seen_at, i.first_seen_at),
        last_reference = case when excluded.last_seen_at >= i.last_seen_at then excluded.last_reference else i.last_reference end,
        last_seen_at = greatest(excluded.last_seen_at, i.last_seen_at);
  return true;
end;
$$;
revoke all on function public.platform_record_open_incident(uuid,text,smallint,text,smallint,uuid) from public, anon, authenticated;
grant execute on function public.platform_record_open_incident(uuid,text,smallint,text,smallint,uuid) to service_role;

create function public.superadmin_open_incidents(
  p_company uuid default null, p_platform_only boolean default false, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.is_platform_superadmin() is not true then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_offset is null or p_offset < 0 or p_offset >= 5000 then
    raise exception 'Página no válida' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'at_capacity', (select count(*) >= 5000 from app_private.platform_open_incidents),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.last_seen_at desc, x.id desc)
      from (
        select i.id, i.tenant_id, t.name as company_name, i.area, i.http_status, i.reason,
          nullif(i.upstream_status, 0) as upstream_status, i.last_reference, i.occurrences,
          i.first_seen_at, i.last_seen_at
        from app_private.platform_open_incidents i
        left join public.tenants t on t.id = i.tenant_id
        where (p_company is null or i.tenant_id = p_company)
          and (not coalesce(p_platform_only, false) or i.tenant_id is null)
        order by i.last_seen_at desc, i.id desc
        limit 51 offset p_offset
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

create function public.superadmin_resolve_open_incident(p_id uuid, p_occurrences bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if public.is_platform_superadmin() is not true then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  -- Do not discard a new occurrence arriving while the administrator was looking.
  delete from app_private.platform_open_incidents i where i.id = p_id and i.occurrences = p_occurrences;
  return found;
end;
$$;
revoke all on function public.superadmin_open_incidents(uuid,boolean,integer),
  public.superadmin_resolve_open_incident(uuid,bigint) from public, anon, service_role;
grant execute on function public.superadmin_open_incidents(uuid,boolean,integer),
  public.superadmin_resolve_open_incident(uuid,bigint) to authenticated;
