-- Allow a signed-in field user to connect only the report scope. Per-visit
-- entitlements, individual/team assignment and open status are checked separately.
create function public.mcp_my_field_report_access(p_tenant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.tenant_can_write(p_tenant) and exists (
    select 1
    from public.memberships m
    join public.tenants t on t.id = m.tenant_id
    where m.tenant_id = p_tenant
      and m.user_id = (select auth.uid())
      and m.role::text in ('technician', 'user')
      and (
        t.is_complimentary
        or app_private.has_paid_company_ai(m.tenant_id, m.user_id)
        or exists (
          select 1 from app_private.ai_assignments a
          where a.tenant_id = m.tenant_id and a.user_id = m.user_id
            and a.enabled and a.valid_until > now()
        )
      )
  ), false);
$$;

revoke all on function public.mcp_my_field_report_access(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mcp_my_field_report_access(uuid) to authenticated;
notify pgrst, 'reload schema';
