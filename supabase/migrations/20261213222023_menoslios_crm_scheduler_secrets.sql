-- Keep the existing cron job, but give this dispatcher an independent configuration.
-- Missing, duplicate or invalid CRM configuration deliberately leaves the outbox untouched.
create or replace function app_private.dispatch_menoslios_crm_events() returns void
language plpgsql security definer set search_path = '' as $$
declare
  project_url text;
  secret text;
begin
  if not exists (
    select 1 from app_private.menoslios_crm_outbox
    where delivered_at is null and due_at <= now() and (lease_until is null or lease_until < now())
  ) then return; end if;

  select min(decrypted_secret) into project_url from vault.decrypted_secrets
    where name = 'menoslios_crm_project_url' having count(*) = 1;
  select min(decrypted_secret) into secret from vault.decrypted_secrets
    where name = 'menoslios_crm_cron_secret' having count(*) = 1;

  if project_url is null or project_url !~ '^https://[a-z0-9]{20}\.supabase\.co/?$'
    or secret is null or octet_length(secret) <> 64 or secret !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  perform net.http_post(
    url := rtrim(project_url, '/') || '/functions/v1/menoslios-crm',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 35000
  );
end;
$$;
revoke all on function app_private.dispatch_menoslios_crm_events() from public, anon, authenticated;
