-- While real onboarding payments are closed, any owner of a new unpaid company
-- reaches the Redsys test checkout (fake merchant, nothing charged). The Edge
-- Function only offers it when MENOSLIOS_ONBOARDING_PAYMENTS_LIVE is not 'true'.
create or replace function app_private.redsys_test_company(p_tenant uuid, p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from app_private.company_onboarding o
    join public.tenants t on t.id = o.tenant_id
    join public.memberships m on m.tenant_id = t.id and m.user_id = o.owner_id
    where t.id = p_tenant and m.user_id = p_actor and m.role = 'admin'
      and o.booked_at is null and not t.is_complimentary
      and t.subscription_status not in ('active','past_due')
      and t.next_plan is null and t.billing_fixed_net_cents is null
      and not exists(select 1 from public.tenant_modules tm where tm.tenant_id = t.id and tm.gifted)
      and not exists(select 1 from public.billing_payments p
        where p.tenant_id = t.id and p.status in ('pending','succeeded'))
  );
$$;
