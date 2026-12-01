import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

describe('activation-anchored Lía credits', () => {
  const db = new PGlite()
  const courtesy = '00000000-0000-4000-8000-000000000001'
  const paid = '00000000-0000-4000-8000-000000000002'
  const assigned = '00000000-0000-4000-8000-000000000003'
  const user = '00000000-0000-4000-8000-000000000004'
  const worker = '00000000-0000-4000-8000-000000000005'
  const visit = '00000000-0000-4000-8000-000000000006'
  const scalar = async <T>(query: string, values: unknown[] = []) =>
    (await db.query<{ result: T }>(query, values)).rows[0]?.result
  const reserve = (tenantId: string, who = user, task = 'estimate') =>
    scalar<string>('select public.reserve_ai_request($1,$2,$3) result', [tenantId, who, task])
  const credits = (tenantId: string) =>
    scalar<{ monthly_used: number; extra_remaining: number; renews_at: string }>(
      'select public.ai_my_credits($1) result',
      [tenantId],
    )
  const activatePaidModules = () => db.query('select app_private.apply_paid_modules($1)', [paid])
  const anchor = (tenantId: string) =>
    scalar<Date>('select app_private.ai_quota_anchor($1,$2,now()) result', [tenantId, user])

  async function migration(file: string) {
    await db.exec(
      await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), 'utf8'),
    )
  }

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema app_private; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table public.tenants (
        id uuid primary key, created_at timestamptz not null default now(), is_complimentary bool not null,
        billing_interval text, can_write bool not null default true
      );
      create table public.memberships (
        tenant_id uuid, user_id uuid, role text, created_at timestamptz not null default now(),
        primary key (tenant_id,user_id)
      );
      create table public.tenant_modules (
        tenant_id uuid, module_code text, enabled bool not null, gifted bool not null default false,
        next_enabled bool, updated_at timestamptz not null default now(),
        monthly_cents int not null default 375, yearly_cents int not null default 4500,
        primary key (tenant_id,module_code)
      );
      create table public.billing_payments (
        tenant_id uuid, status text, settled_at timestamptz, module_net_cents int, period text
      );
      create table public.billing_agreement_log (tenant_id uuid, changed_at timestamptz, scheduled_terms jsonb);
      create table app_private.platform_activity_events (
        tenant_id uuid, subject text, kind text, occurred_at timestamptz, after_value jsonb
      );
      create function public.tenant_can_write(p_tenant uuid) returns bool language sql stable as $$
        select coalesce((select can_write from public.tenants where id=p_tenant),false) $$;
      create function app_private.has_paid_company_ai(p_tenant uuid,p_user uuid) returns bool
      language sql stable as $$
        select exists(select 1 from public.tenant_modules where tenant_id=p_tenant
          and module_code='ai' and (enabled or gifted))
          and exists(select 1 from public.memberships
          where tenant_id=p_tenant and user_id=p_user and role='admin')
      $$;
      create table public.service_visits (
        id uuid, tenant_id uuid, title text, status text, assigned_user_id uuid, work_team_id uuid
      );
      create table public.work_team_members (tenant_id uuid, team_id uuid, user_id uuid);
      insert into public.tenants(id,is_complimentary,billing_interval)
        values ('${courtesy}',true,null),('${paid}',false,'year'),('${assigned}',false,'month');
      insert into public.memberships(tenant_id,user_id,role) values
        ('${courtesy}','${user}','admin'),('${courtesy}','${worker}','technician'),
        ('${paid}','${user}','admin'),('${assigned}','${user}','admin');
      insert into public.service_visits values ('${visit}','${courtesy}','Parte ficticio','scheduled','${worker}',null);
      insert into public.tenant_modules(tenant_id,module_code,enabled,next_enabled)
        values ('${paid}','ai',false,true);
      insert into public.billing_payments values ('${paid}','failed',now(),4500,'year');
      select set_config('test.uid','${user}',false);
    `)
    await migration('20261123221018_ai_access_reservations.sql')
    await migration('20261124194446_ai_monthly_credits.sql')
    await db.exec(`
      create or replace function public.ai_my_access(p_tenant uuid) returns bool
      language sql stable security definer as $$
        select public.tenant_can_write(p_tenant) and exists (
          select 1 from public.memberships m join public.tenants t on t.id=m.tenant_id
          where m.tenant_id=p_tenant and m.user_id=auth.uid() and m.role='admin'
            and (t.is_complimentary or app_private.has_paid_company_ai(t.id,m.user_id)
              or exists(select 1 from app_private.ai_assignments a where a.tenant_id=t.id
                and a.user_id=m.user_id and a.enabled and a.valid_until>now()))
        )
      $$;
      insert into app_private.ai_monthly_usage values (
        '${courtesy}','${user}',date_trunc('month',now() at time zone 'Europe/Madrid')::date,499
      );
      insert into app_private.ai_credit_balances values ('${courtesy}','${user}',2);
    `)
    await migration('20261130082225_visit_report_ai.sql')
    await migration('20261201094635_ai_quota_activation_monthly.sql')
  }, 30_000)

  afterAll(async () => db.close())

  it.each([
    ['2027-01-31 16:00+01', '2027-02-28 15:59+01', '2027-01-31T15:00Z', '2027-02-28T15:00Z'],
    ['2027-01-31 16:00+01', '2027-02-28 16:00+01', '2027-02-28T15:00Z', '2027-03-31T14:00Z'],
    ['2028-01-31 16:00+01', '2028-02-29 16:00+01', '2028-02-29T15:00Z', '2028-03-31T14:00Z'],
    ['2026-11-15 12:00+01', '2026-12-01 12:00+01', '2026-11-15T11:00Z', '2026-12-15T11:00Z'],
    ['2027-01-28 02:30+01', '2027-03-28 01:29Z', '2027-02-28T01:30Z', '2027-03-28T01:30Z'],
    ['2027-01-28 02:30+01', '2027-03-28 01:30Z', '2027-03-28T01:30Z', '2027-04-28T00:30Z'],
    ['2026-10-25 02:30+02', '2026-10-25 02:30+02', '2026-10-25T00:30Z', '2026-11-25T01:30Z'],
  ])('uses the original day and Madrid wall time (%s / %s)', async (start, at, first, next) => {
    const { rows } = await db.query<{ starts_at: Date; ends_at: Date }>(
      'select * from app_private.ai_quota_cycle($1,$2)',
      [start, at],
    )
    expect(rows[0]?.starts_at).toEqual(new Date(first))
    expect(rows[0]?.ends_at).toEqual(new Date(next))
  })

  it('carries usage without charging extras until the included quota is exhausted', async () => {
    expect(await credits(courtesy)).toMatchObject({ monthly_used: 499, extra_remaining: 2 })
    expect(await reserve(courtesy)).toBe('allowed')
    expect(await credits(courtesy)).toMatchObject({ monthly_used: 500, extra_remaining: 2 })
    expect(await reserve(courtesy, user, 'receipt')).toBe('allowed')
    expect(await reserve(courtesy)).toBe('allowed')
    expect(await reserve(courtesy)).toBe('limit')
    expect(await credits(courtesy)).toMatchObject({ monthly_used: 500, extra_remaining: 0 })
    expect(await scalar<number>('select requests result from app_private.ai_monthly_usage')).toBe(
      499,
    )
    expect(await scalar<number>('select requests result from app_private.ai_rolling_usage')).toBe(1)
  })

  it('keeps office and visit authorization but counts both against the same person’s cycle', async () => {
    await db.query('update public.service_visits set assigned_user_id=$2 where id=$1', [
      visit,
      user,
    ])
    const request = (who: string) =>
      scalar('select public.reserve_ai_visit_report($1,$2,$3) result', [courtesy, who, visit])
    expect(await request(user)).toEqual({ status: 'limit' })
    expect(await request(worker)).toEqual({ status: 'forbidden' })
    await db.query('update public.service_visits set assigned_user_id=$2 where id=$1', [
      visit,
      worker,
    ])
    expect(await request(worker)).toEqual({ status: 'allowed', title: 'Parte ficticio' })
    expect(await reserve(courtesy, worker)).toBe('forbidden')
  })

  it('starts on verified paid activation, not on scheduling or a failed payment, and ignores renewal/toggles', async () => {
    expect(await reserve(paid)).toBe('forbidden')
    expect(await credits(paid)).toBeNull()
    expect(
      await scalar(
        'select paid_at result from app_private.ai_company_quota_anchors where tenant_id=$1',
        [paid],
      ),
    ).toBeUndefined()
    await activatePaidModules()
    const first = await anchor(paid)
    expect(Date.now() - (first?.getTime() ?? 0)).toBeLessThan(30_000)
    expect(await reserve(paid)).toBe('allowed')
    expect(await credits(paid)).toMatchObject({ monthly_used: 1, extra_remaining: 0 })
    expect(
      (await db.query('select * from app_private.ai_quota_cycle($1,now())', [first])).rows[0],
    ).toMatchObject({ starts_at: first })
    await db.query('update public.tenant_modules set next_enabled=false where tenant_id=$1', [paid])
    await activatePaidModules()
    expect(await reserve(paid)).toBe('forbidden')
    await db.query('update public.tenant_modules set next_enabled=true where tenant_id=$1', [paid])
    await activatePaidModules()
    expect(await anchor(paid)).toEqual(first)
    expect(await credits(paid)).toMatchObject({ monthly_used: 1, extra_remaining: 0 })
  })

  it('anchors an already enabled free module when its first paid selection settles', async () => {
    const company = '00000000-0000-4000-8000-000000000009'
    await db.query(
      "insert into public.tenants(id,is_complimentary,billing_interval) values ($1,true,'year')",
      [company],
    )
    await db.query(
      "insert into public.memberships(tenant_id,user_id,role) values ($1,$2,'admin')",
      [company, user],
    )
    await db.query(
      "insert into public.tenant_modules(tenant_id,module_code,enabled,next_enabled,monthly_cents,yearly_cents) values ($1,'ai',true,true,0,0)",
      [company],
    )
    await db.query('select app_private.apply_paid_modules($1)', [company])
    expect(
      await scalar(
        'select paid_at result from app_private.ai_company_quota_anchors where tenant_id=$1',
        [company],
      ),
    ).toBeNull()
    await db.query('update public.tenants set is_complimentary=false where id=$1', [company])
    await db.query(
      'update public.tenant_modules set next_enabled=true,monthly_cents=375,yearly_cents=4500 where tenant_id=$1',
      [company],
    )
    await db.query('select app_private.apply_paid_modules($1)', [company])
    const paidAt = await scalar<Date>(
      'select paid_at result from app_private.ai_company_quota_anchors where tenant_id=$1',
      [company],
    )
    expect(paidAt?.getTime()).toBeGreaterThan(Date.now() - 30_000)
    expect(await anchor(company)).toEqual(paidAt)
  })

  it('uses the first verified named entitlement date and never refreshes on its extension', async () => {
    const grant = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString()
    await db.query(
      "insert into app_private.ai_assignments (tenant_id,user_id,enabled,valid_until,quota_activated_at) values ($1,$2,true,now()+interval '1 year',$3)",
      [assigned, user, grant],
    )
    expect(await anchor(assigned)).toEqual(new Date(grant))
    await db.query(
      "update app_private.ai_assignments set valid_until=now()+interval '2 years',quota_activated_at=now() where tenant_id=$1",
      [assigned],
    )
    expect(await anchor(assigned)).toEqual(new Date(grant))
  })

  it('uses the trusted grant time for a gift and preserves its allowance if toggled', async () => {
    const gift = '00000000-0000-4000-8000-000000000007'
    await db.query(
      "insert into public.tenants(id,created_at,is_complimentary) values ($1,now()-interval '10 years',false)",
      [gift],
    )
    await db.query(
      "insert into public.memberships(tenant_id,user_id,role) values ($1,$2,'admin')",
      [gift, user],
    )
    expect(await reserve(gift)).toBe('forbidden')
    await db.query(
      "insert into public.tenant_modules(tenant_id,module_code,enabled,gifted) values ($1,'ai',false,true)",
      [gift],
    )
    const first = await anchor(gift)
    expect(first?.getTime()).toBeGreaterThan(Date.now() - 30_000)
    expect(await reserve(gift)).toBe('allowed')
    await db.query('update public.tenant_modules set gifted=false where tenant_id=$1', [gift])
    expect(await reserve(gift)).toBe('forbidden')
    await db.query('update public.tenant_modules set gifted=true where tenant_id=$1', [gift])
    expect(await anchor(gift)).toEqual(first)
    expect(await credits(gift)).toMatchObject({ monthly_used: 1, extra_remaining: 0 })
  })

  it('records first courtesy activation on a preexisting company, not its creation or later edits', async () => {
    const company = '00000000-0000-4000-8000-000000000008'
    await db.query(
      "insert into public.tenants(id,created_at,is_complimentary) values ($1,now()-interval '10 years',false)",
      [company],
    )
    await db.query(
      "insert into public.memberships(tenant_id,user_id,role) values ($1,$2,'admin')",
      [company, user],
    )
    expect(await reserve(company)).toBe('forbidden')
    await db.query('update public.tenants set is_complimentary=true where id=$1', [company])
    const first = await anchor(company)
    expect(first?.getTime()).toBeGreaterThan(Date.now() - 30_000)
    expect(await reserve(company)).toBe('allowed')
    await db.query("update public.tenants set created_at=now()-interval '2 days' where id=$1", [
      company,
    ])
    expect(await anchor(company)).toEqual(first)
    expect(await credits(company)).toMatchObject({ monthly_used: 1, extra_remaining: 0 })
  })

  it('caps overlapping legacy buckets once and never carries them into the next cycle', async () => {
    await db.exec(`create or replace function app_private.ai_quota_cutover() returns timestamptz
      language sql immutable set search_path = '' as $$ select '2026-12-01T10:00:00+01:00'::timestamptz $$;`)
    await db.query(
      `insert into app_private.ai_monthly_usage(tenant_id,user_id,month,requests)
        values ($1,$2,'2026-10-01',500),($1,$2,'2026-11-01',400),($1,$2,'2026-12-01',200)`,
      [paid, user],
    )
    const carried = (start: string, end: string) =>
      scalar('select app_private.ai_legacy_quota_used($1,$2,$3,$4) result', [
        paid,
        user,
        start,
        end,
      ])
    expect(await carried('2026-11-15 16:00+01', '2026-12-15 16:00+01')).toBe(500)
    expect(await carried('2026-12-15 16:00+01', '2027-01-15 16:00+01')).toBe(0)
    expect(await carried('2026-10-15 16:00+02', '2026-11-15 16:00+01')).toBe(0)
  })

  it('keeps accounting private and does not widen the public reservation grant', async () => {
    const { rows } = await db.query(`select
      has_table_privilege('authenticated','app_private.ai_rolling_usage','select') as usage,
      has_table_privilege('service_role','app_private.ai_company_quota_anchors','update') as anchors,
      has_function_privilege('authenticated','public.reserve_ai_request(uuid,uuid,text)','execute') as reserve,
      has_function_privilege('service_role','public.reserve_ai_request(uuid,uuid,text)','execute') as service`)
    expect(rows[0]).toEqual({ usage: false, anchors: false, reserve: false, service: true })
  })
})
