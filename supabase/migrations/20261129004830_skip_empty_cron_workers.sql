-- Keep the existing jobs and dispatchers, but don't ask Edge to check empty queues.
-- Only queue presence is checked here. The claims keep their lease/eligibility logic,
-- and the Calendar enqueue trigger continues to dispatch directly after an insert.
do $migration$
declare
  target record;
  existing cron.job%rowtype;
begin
  for target in
    select * from (values
      (
        'contract-invoice-email-worker',
        'public.run_contract_invoice_email_worker()',
        'public.contract_invoice_deliveries'::regclass,
        'select public.run_contract_invoice_email_worker() where exists (select 1 from public.contract_invoice_deliveries where status in (''pending'', ''processing''))'
      ),
      (
        'google-calendar-sync',
        'public.run_google_calendar_sync_worker()',
        'public.google_calendar_sync_jobs'::regclass,
        'select public.run_google_calendar_sync_worker() where exists (select 1 from public.google_calendar_sync_jobs)'
      )
    ) as configured(job_name, dispatcher, queue, gated_command)
  loop
    select * into strict existing
      from cron.job
     where jobname = target.job_name and database = current_database();

    if existing.command = target.gated_command then
      continue;
    end if;

    if lower(btrim(existing.command, ' ;')) is distinct from 'select ' || target.dispatcher then
      raise exception 'Unexpected command for cron job %', target.job_name;
    end if;

    -- The scheduler needs the whole queue, not a subset filtered by a tenant policy.
    if not has_table_privilege(existing.username, target.queue, 'SELECT')
       or not exists (
         select 1 from pg_roles where rolname = existing.username and (rolsuper or rolbypassrls)
       ) then
      raise exception 'Cron job % cannot safely read its queue', target.job_name;
    end if;

    perform cron.alter_job(existing.jobid, command := target.gated_command);
  end loop;
end;
$migration$;
