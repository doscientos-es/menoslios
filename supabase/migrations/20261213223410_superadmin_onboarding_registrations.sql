-- Read-only view of guided registrations. No owner, contact or booking credentials leave private tables.
create function public.superadmin_onboarding_registrations(
  p_search text default '', p_stage text default null, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  needle text := left(trim(coalesce(p_search, '')), 120);
  result jsonb;
begin
  if public.is_platform_superadmin() is not true then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  if p_offset is null or p_offset < 0
    or (p_stage is not null and p_stage not in ('selection','pending','billing_issue','booking','complete','archived')) then
    raise exception 'Filtros de altas no válidos' using errcode = '22023';
  end if;

  with registrations as (
    select t.id, t.name, t.created_at,
      case
        when a.archived_at is not null then 'archived'
        when o.booked_at is not null or t.is_complimentary then 'complete'
        when t.subscription_status = 'active' and t.current_period_end > now() and p.status = 'succeeded' then 'booking'
        when t.subscription_status in ('active','past_due') or p.status = 'failed' then 'billing_issue'
        when p.status = 'pending' then 'pending'
        else 'selection'
      end stage,
      case when o.booked_at is not null then o.appointment_at end appointment_at
    from app_private.company_onboarding o
    join public.tenants t on t.id = o.tenant_id
    left join app_private.platform_archived_companies a on a.tenant_id = t.id and a.restored_at is null
    left join lateral (
      select b.status from public.billing_payments b
      where b.tenant_id = t.id and b.kind = 'first'
      order by b.created_at desc, b.id desc limit 1
    ) p on true
    where needle = '' or strpos(lower(t.name), lower(needle)) > 0
  ), filtered as (
    select * from registrations where p_stage is null or stage = p_stage
  ), page as (
    select * from filtered order by created_at desc, id desc limit 50 offset p_offset
  )
  select jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(to_jsonb(page) order by page.created_at desc, page.id desc), '[]'::jsonb) from page),
    'total', (select count(*) from filtered)
  ) into result;
  return result;
end;
$$;
revoke all on function public.superadmin_onboarding_registrations(text,text,integer) from public, anon, authenticated;
grant execute on function public.superadmin_onboarding_registrations(text,text,integer) to authenticated;
