import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const invoiceMigration = '20261113151252_contract_invoice_automation.sql'
const calendarMigration = '20261124180513_google_calendar_immediate_sync.sql'
const gateMigration = '20261129004830_skip_empty_cron_workers.sql'

const migration = (name: string) =>
  readFile(new URL(`../../../supabase/migrations/${name}`, import.meta.url), 'utf8')

function functionDefinition(sql: string, name: string) {
  const position = sql.indexOf(`function ${name}(`)
  const start = sql.lastIndexOf('create ', position)
  const body = sql.indexOf('$$', position)
  const end = sql.indexOf('$$;', body + 2)
  if (position === -1 || start === -1 || body === -1 || end === -1)
    throw new Error(`Missing SQL function ${name}`)
  return sql.slice(start, end + 3)
}

describe('cron worker dispatch migration', () => {
  const db = new PGlite()
  const invoiceWorker = 'public.run_contract_invoice_email_worker'
  const calendarWorker = 'public.run_google_calendar_sync_worker'
  const claimFingerprint = () =>
    db.query(`select oid, proname, prosrc from pg_proc
      where proname in ('claim_contract_invoice_delivery', 'claim_google_calendar_sync_job')
      order by proname`)
  const schedules = () =>
    db.query('select jobid,jobname,schedule,database,username,active from cron.job order by jobid')
  const poll = async (name: string) => {
    const result = await db.query<{ command: string }>(
      'select command from cron.job where jobname=$1',
      [name],
    )
    const command = result.rows[0]?.command
    if (!command) throw new Error(`Missing cron job ${name}`)
    await db.exec(command)
  }
  const dispatchers = () =>
    db.query(`select oid, proname, prosrc, proacl, proconfig, provolatile, prosecdef, proowner
      from pg_proc where proname in ('run_contract_invoice_email_worker', 'run_google_calendar_sync_worker')
      order by proname`)
  const listed = () =>
    db
      .query<{ endpoint: string; timeout: number }>(`select
      regexp_replace(url, '^.*/', '') as endpoint, timeout
      from net.mock_posts order by id`)
      .then((result) => result.rows)

  const invoiceInsert = (status: 'pending' | 'processing' | 'sent' | 'failed') =>
    db.query(
      `insert into public.contract_invoice_deliveries(status,next_attempt_at,lease_until)
       values ($1, '2099-01-01 00:00:00+00', '2099-01-01 00:00:01+00')`,
      [status],
    )

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema app_private;
      create schema vault;
      create schema net;
      create schema cron;
      create table cron.job(jobid bigint primary key, jobname text, schedule text, command text,
        database text default current_database(), username text default current_user,
        active boolean default true);
      insert into cron.job(jobid,jobname,schedule,command) values
        (25,'contract-invoice-email-worker','*/5 * * * *','select public.run_contract_invoice_email_worker()'),
        (26,'google-calendar-sync','* * * * *','select public.run_google_calendar_sync_worker()');
      create function cron.alter_job(job_id bigint, schedule text default null,
        command text default null, database text default null, username text default null,
        active boolean default null) returns void
        language sql as $$ update cron.job set
          schedule = coalesce($2, cron.job.schedule),
          command = coalesce($3, cron.job.command),
          database = coalesce($4, cron.job.database),
          username = coalesce($5, cron.job.username),
          active = coalesce($6, cron.job.active)
        where jobid = $1 $$;
      create table public.contract_invoice_deliveries (
        status text not null check (status in ('pending','processing','sent','failed')),
        next_attempt_at timestamptz not null, lease_until timestamptz);
      create table public.google_calendar_sync_jobs (
        id integer generated always as identity, generation bigint not null default 0,
        available_at timestamptz not null default clock_timestamp(), lease_until timestamptz);
      create table vault.mock_secrets(name text primary key);
      insert into vault.mock_secrets values ('contract_invoice_cron_secret'),('google_calendar_sync_cron_secret');
      create function vault.mock_read() returns text language plpgsql as $$
        begin
          if current_setting('test.vault_blocked', true) = 'yes' then
            raise exception 'Dispatcher unexpectedly read Vault';
          end if;
          return 'synthetic-dispatch-credential';
        end;
      $$;
      create view vault.decrypted_secrets as select name, vault.mock_read() as decrypted_secret
        from vault.mock_secrets;
      create table net.mock_posts (
        id integer generated always as identity, url text not null, timeout integer not null);
      create function net.http_post(url text, body jsonb default '{}'::jsonb,
        params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb,
        timeout_milliseconds int default 2000) returns bigint
      language plpgsql as $$
        begin
          if body <> '{}'::jsonb or params <> '{}'::jsonb or
             headers is distinct from jsonb_build_object('Content-Type', 'application/json',
              'x-cron-secret', 'synthetic-dispatch-credential') then
            raise exception 'Unexpected dispatcher payload';
          end if;
          insert into net.mock_posts(url, timeout) values (url, timeout_milliseconds);
          return 1;
        end;
      $$;
    `)

    const invoiceBaseline = await migration(invoiceMigration)
    const calendarBaseline = await migration(calendarMigration)
    const calendarClaims = await migration('20261124211802_google_calendar_all_roles.sql')
    await db.exec(functionDefinition(invoiceBaseline, invoiceWorker))
    await db.exec(functionDefinition(calendarBaseline, calendarWorker))
    await db.exec(calendarBaseline.slice(calendarBaseline.indexOf('create function app_private.')))
    await db.exec(functionDefinition(invoiceBaseline, 'public.claim_contract_invoice_delivery'))
    await db.exec(functionDefinition(calendarClaims, 'public.claim_google_calendar_sync_job'))
    await db.exec(`
      revoke all on function public.run_contract_invoice_email_worker() from public, anon, authenticated, service_role;
      revoke all on function public.run_google_calendar_sync_worker() from public, anon, authenticated;
      grant execute on function public.run_google_calendar_sync_worker() to service_role;
    `)

    const baselineClaim = await claimFingerprint()
    const baselineDispatchers = await dispatchers()
    const baselineSchedules = await schedules()
    const gate = await migration(gateMigration)
    await db.exec(gate)
    await db.exec(gate)
    expect(await claimFingerprint()).toEqual(baselineClaim)
    expect(await dispatchers()).toEqual(baselineDispatchers)
    expect(await schedules()).toEqual(baselineSchedules)
  })

  beforeEach(async () => {
    await db.exec(`
      truncate public.contract_invoice_deliveries, public.google_calendar_sync_jobs, net.mock_posts;
      select set_config('test.vault_blocked', 'no', false)
    `)
  })

  afterAll(async () => db.close())

  it('exits before reading Vault when both queues are empty', async () => {
    await db.exec(`
      select set_config('test.vault_blocked', 'yes', false);
    `)
    await poll('contract-invoice-email-worker')
    await poll('google-calendar-sync')
    expect(await listed()).toEqual([])
  })

  it('ignores terminal invoices but dispatches even delayed retries and leased deliveries', async () => {
    await invoiceInsert('sent')
    await invoiceInsert('failed')
    await poll('contract-invoice-email-worker')
    expect(await listed()).toEqual([])
    await invoiceInsert('pending')
    await poll('contract-invoice-email-worker')
    await db.exec(
      "update public.contract_invoice_deliveries set status='processing' where status='pending'",
    )
    await poll('contract-invoice-email-worker')
    expect(await listed()).toEqual([
      { endpoint: 'contract-invoice-worker', timeout: 2_000 },
      { endpoint: 'contract-invoice-worker', timeout: 2_000 },
    ])
  })

  it('preserves the immediate Calendar trigger and de-duplicates its wake within a transaction', async () => {
    await db.exec(`
      begin;
      insert into public.google_calendar_sync_jobs default values;
      insert into public.google_calendar_sync_jobs default values;
      commit;
    `)
    expect(await listed()).toEqual([{ endpoint: 'google-calendar-sync-worker', timeout: 60_000 }])
  })

  it('keeps periodic Calendar retries even when all rows are delayed or leased', async () => {
    await db.exec(`
      insert into public.google_calendar_sync_jobs(available_at,lease_until)
        values ('2099-01-01 00:00:00+00', '2099-01-01 00:00:01+00');
    `)
    expect(await listed()).toEqual([])
    await poll('google-calendar-sync')
    expect(await listed()).toEqual([{ endpoint: 'google-calendar-sync-worker', timeout: 60_000 }])
  })

  it('does not retain a Calendar wake when the enclosing transaction rolls back', async () => {
    await db.exec(`
      begin;
      insert into public.google_calendar_sync_jobs default values;
      rollback;
    `)
    await poll('google-calendar-sync')
    expect(await listed()).toEqual([])
  })

  it('rolls back without overriding a separately customized job command', async () => {
    const gate = await migration(gateMigration)
    const commands = () => db.query('select command from cron.job order by jobid')
    const before = await commands()
    await expect(
      db.transaction(async (tx) => {
        await tx.exec(`update cron.job set command = 'select 1' where jobid = 26`)
        await tx.exec(gate)
      }),
    ).rejects.toThrow('Unexpected command for cron job google-calendar-sync')
    expect(await commands()).toEqual(before)
  })

  it('will not gate a job that cannot see the complete queue', async () => {
    const gate = await migration(gateMigration)
    await expect(
      db.transaction(async (tx) => {
        await tx.exec(`update cron.job set username = 'authenticated',
          command = 'select public.run_google_calendar_sync_worker()' where jobid = 26`)
        await tx.exec(gate)
      }),
    ).rejects.toThrow('Cron job google-calendar-sync cannot safely read its queue')
  })
})
