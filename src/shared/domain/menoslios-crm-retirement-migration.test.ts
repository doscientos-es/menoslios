import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

describe('retiring the Menos Líos CRM sender', () => {
  const db = new PGlite()
  const migration = new URL(
    '../../../supabase/migrations/20261213223422_retire_menoslios_crm_sender.sql',
    import.meta.url,
  )

  beforeAll(async () => {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema cron;
      create schema app_private;
      create table cron.job (jobid bigint primary key, jobname text, active boolean);
      insert into cron.job values (1,'menoslios-crm',true), (2,'send-reminders',true), (3,'other',false);
      create function cron.alter_job(job_id bigint, active boolean) returns void language sql
        as $$ update cron.job set active = $2 where jobid = $1 $$;

      create table app_private.company_onboarding (tenant_id int primary key, booked_at timestamptz);
      create table app_private.menoslios_crm_outbox (
        id uuid primary key default gen_random_uuid(), tenant_id int, kind text,
        attempts int default 0, delivered_at timestamptz
      );
      create table app_private.onboarding_audit (tenant_id int not null);
      create table app_private.dispatch_log (id int);
      create function app_private.queue_menoslios_crm_event() returns trigger
      language plpgsql security definer as $$
      begin
        insert into app_private.menoslios_crm_outbox(tenant_id,kind)
        values (new.tenant_id,case tg_op when 'INSERT' then 'registration' else 'booking' end);
        return new;
      end;
      $$;
      create function app_private.audit_company_onboarding() returns trigger
      language plpgsql as $$
      begin
        insert into app_private.onboarding_audit values (new.tenant_id);
        return new;
      end;
      $$;
      create trigger menoslios_crm_registration after insert on app_private.company_onboarding
        for each row execute function app_private.queue_menoslios_crm_event();
      create trigger menoslios_crm_booking after update of booked_at on app_private.company_onboarding
        for each row when (old.booked_at is null and new.booked_at is not null)
        execute function app_private.queue_menoslios_crm_event();
      create trigger independent_onboarding_audit after insert on app_private.company_onboarding
        for each row execute function app_private.audit_company_onboarding();
      create function app_private.dispatch_menoslios_crm_events() returns void
      language sql security definer as $$ insert into app_private.dispatch_log values (1) $$;
      create function public.claim_menoslios_crm_event()
      returns table (id uuid, lease_id uuid, payload jsonb) language sql security definer as $$
        select o.id, gen_random_uuid(), '{}'::jsonb from app_private.menoslios_crm_outbox o;
      $$;
      create function public.finish_menoslios_crm_event(p_id uuid, p_lease uuid, p_delivered boolean)
      returns boolean language plpgsql security definer as $$
      begin
        update app_private.menoslios_crm_outbox set attempts = attempts + 1 where id = p_id;
        return found;
      end;
      $$;
      grant execute on function public.claim_menoslios_crm_event() to service_role;
      grant execute on function public.finish_menoslios_crm_event(uuid,uuid,boolean) to service_role;

      insert into app_private.company_onboarding (tenant_id) values (1), (2);
      update app_private.menoslios_crm_outbox set delivered_at = now(), attempts = 2 where tenant_id = 1;
    `)
  })

  afterAll(async () => db.close())

  it('disables only the CRM job, preserves history, and leaves company onboarding working', async () => {
    const historicalRows = () =>
      db.query('select * from app_private.menoslios_crm_outbox order by tenant_id, kind')
    const before = (await historicalRows()).rows
    const retire = await readFile(migration, 'utf8')
    await db.exec(retire)
    await db.exec(retire)

    expect((await db.query('select jobname,active from cron.job order by jobid')).rows).toEqual([
      { jobname: 'menoslios-crm', active: false },
      { jobname: 'send-reminders', active: true },
      { jobname: 'other', active: false },
    ])

    await db.exec(`
      insert into app_private.company_onboarding (tenant_id) values (3);
      update app_private.company_onboarding set booked_at = now() where tenant_id = 3;
      select app_private.dispatch_menoslios_crm_events();
    `)
    expect(
      (await db.query('select tenant_id from app_private.onboarding_audit order by tenant_id'))
        .rows,
    ).toEqual([{ tenant_id: 1 }, { tenant_id: 2 }, { tenant_id: 3 }])
    expect((await db.query('select * from app_private.dispatch_log')).rows).toEqual([])
    expect((await db.query('select * from public.claim_menoslios_crm_event()')).rows).toEqual([])
    expect(
      (await db.query('select public.finish_menoslios_crm_event(null,null,true) as finished')).rows,
    ).toEqual([{ finished: false }])
    expect((await historicalRows()).rows).toEqual(before)
    expect(before).toHaveLength(2)

    for (const role of ['anon', 'authenticated', 'service_role']) {
      const result = await db.query(
        `select has_function_privilege($1::name,'public.claim_menoslios_crm_event()','execute') claim,
                has_function_privilege($1::name,'public.finish_menoslios_crm_event(uuid,uuid,boolean)','execute') finish`,
        [role],
      )
      expect(result.rows).toEqual([{ claim: false, finish: false }])
    }
  })
})
