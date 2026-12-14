-- Menos Líos registrations remain internal; retain the historical CRM outbox.
do $$
declare
  crm_job bigint;
begin
  for crm_job in select jobid from cron.job where jobname = 'menoslios-crm' and active
  loop
    perform cron.alter_job(crm_job, active := false);
  end loop;
end;
$$;

drop trigger if exists menoslios_crm_registration on app_private.company_onboarding;
drop trigger if exists menoslios_crm_booking on app_private.company_onboarding;

-- Even a previously queued cron invocation or a stale worker must not export history.
create or replace function app_private.dispatch_menoslios_crm_events() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  return;
end;
$$;

create or replace function public.claim_menoslios_crm_event()
returns table (id uuid, lease_id uuid, payload jsonb)
language sql stable security invoker set search_path = '' as $$
  select null::uuid, null::uuid, null::jsonb where false;
$$;

create or replace function public.finish_menoslios_crm_event(p_id uuid, p_lease uuid, p_delivered boolean)
returns boolean language sql stable security invoker set search_path = '' as $$
  select false;
$$;

revoke all on function app_private.queue_menoslios_crm_event() from public, anon, authenticated, service_role;
revoke all on function app_private.dispatch_menoslios_crm_events() from public, anon, authenticated, service_role;
revoke all on function public.claim_menoslios_crm_event() from public, anon, authenticated, service_role;
revoke all on function public.finish_menoslios_crm_event(uuid,uuid,boolean) from public, anon, authenticated, service_role;
notify pgrst, 'reload schema';
