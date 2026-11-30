-- Split shared credit accounting from the task-specific authorization gates.
-- The existing estimate/chat and receipt gates keep the same roles and billing rules.
create function app_private.consume_ai_credit(p_tenant uuid, p_user uuid) returns text
language plpgsql set search_path = '' as $$
declare reserved integer;
  current_month date := date_trunc('month', now() at time zone 'Europe/Madrid')::date;
begin
  insert into app_private.ai_monthly_usage as usage (tenant_id, user_id, month, requests)
    values (p_tenant, p_user, current_month, 1)
    on conflict (tenant_id, user_id, month) do update set requests = usage.requests + 1
      where usage.requests < 500 returning requests into reserved;
  if reserved is not null then return 'allowed'; end if;
  update app_private.ai_credit_balances set credits = credits - 1
    where tenant_id = p_tenant and user_id = p_user and credits > 0 returning credits into reserved;
  return case when reserved is null then 'limit' else 'allowed' end;
end;
$$;
revoke all on function app_private.consume_ai_credit(uuid,uuid)
  from public, anon, authenticated, service_role;

create or replace function public.reserve_ai_request(p_tenant uuid, p_user uuid, p_task text) returns text
language plpgsql security definer set search_path = '' as $$
declare member_role text; courtesy boolean;
begin
  if p_tenant is null or p_user is null or p_task is null or p_task not in ('estimate','receipt') then
    return 'forbidden';
  end if;
  select m.role::text, t.is_complimentary into member_role, courtesy
    from public.tenants t join public.memberships m on m.tenant_id = t.id
    where t.id = p_tenant and m.user_id = p_user for update of t, m;
  if member_role is null or not public.tenant_can_write(p_tenant)
    or (p_task = 'estimate' and member_role not in ('owner','admin','editor'))
    or (p_task = 'receipt' and member_role not in ('owner','admin')) then
    return 'forbidden';
  end if;
  if not courtesy and not coalesce(app_private.has_paid_company_ai(p_tenant, p_user),false) then
    perform 1 from app_private.ai_assignments a where a.tenant_id = p_tenant
      and a.user_id = p_user and a.enabled and a.valid_until > now() for update;
    if not found then return 'forbidden'; end if;
  end if;
  return app_private.consume_ai_credit(p_tenant, p_user);
end;
$$;

-- Match the report editor's roles, its individual-over-team assignment rule and
-- its open-status gate. Eligibility does not grant general AI or expense access.
-- Keep named-user billing intact: no courtesy or named entitlement, no generation.
create function app_private.visit_report_ai_title(p_tenant uuid, p_user uuid, p_visit uuid)
returns text language sql stable set search_path = '' as $$
  select v.title
  from public.service_visits v
  join public.tenants t on t.id = v.tenant_id
  join public.memberships m on m.tenant_id = v.tenant_id and m.user_id = p_user
  where v.tenant_id = p_tenant and v.id = p_visit
    and v.status in ('scheduled', 'in_progress')
    and public.tenant_can_write(p_tenant)
    and (
      m.role::text in ('owner','admin','editor')
      or (m.role::text in ('technician','user') and (
        v.assigned_user_id = p_user
        or (v.assigned_user_id is null and exists (
          select 1 from public.work_team_members tm
          where tm.tenant_id = v.tenant_id and tm.team_id = v.work_team_id and tm.user_id = p_user
        ))
      ))
    )
    and (
      t.is_complimentary or app_private.has_paid_company_ai(p_tenant, p_user)
      or exists (
        select 1 from app_private.ai_assignments a
        where a.tenant_id = p_tenant and a.user_id = p_user and a.enabled and a.valid_until > now()
      )
    );
$$;
revoke all on function app_private.visit_report_ai_title(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;

-- A read-only, current-user check for the UI. No visit details are returned.
create function public.ai_my_visit_report_access(p_tenant uuid, p_visit uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app_private.visit_report_ai_title(p_tenant, (select auth.uid()), p_visit) is not null;
$$;
revoke all on function public.ai_my_visit_report_access(uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.ai_my_visit_report_access(uuid,uuid) to authenticated;

-- Only the application server may call this after verifying the caller's token.
-- Recheck the entitlement, credits and visit instead of trusting the UI or client context.
create function public.reserve_ai_visit_report(p_tenant uuid, p_user uuid, p_visit uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  title text;
  result text;
begin
  -- Use the same tenant + membership lock order as the office reservation.
  perform 1 from public.tenants t join public.memberships m on m.tenant_id = t.id
    where t.id = p_tenant and m.user_id = p_user for update of t, m;
  if not found then return jsonb_build_object('status', 'forbidden'); end if;
  perform 1 from app_private.ai_assignments a
    where a.tenant_id = p_tenant and a.user_id = p_user for share;
  title := app_private.visit_report_ai_title(p_tenant, p_user, p_visit);
  if title is null then return jsonb_build_object('status', 'forbidden'); end if;
  result := app_private.consume_ai_credit(p_tenant, p_user);
  if result <> 'allowed' then return jsonb_build_object('status', result); end if;
  return jsonb_build_object('status', 'allowed', 'title', title);
end;
$$;
revoke all on function public.reserve_ai_visit_report(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_ai_visit_report(uuid,uuid,uuid) to service_role;

notify pgrst, 'reload schema';
