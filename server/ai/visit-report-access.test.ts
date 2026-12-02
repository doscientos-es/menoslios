import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = id(1)
const otherTenant = id(2)
const worker = id(3)
const teammate = id(4)
const office = id(5)
const individual = id(6)
const teamVisit = id(7)
const closed = id(8)
const foreign = id(9)
const team = id(10)
const unlicensed = id(11)

describe('visit report AI access', () => {
  const db = new PGlite()

  const scalar = async <T>(query: string, params: string[]) =>
    (await db.query<{ result: T }>(query, params)).rows[0]?.result
  const reserve = (user: string, visit: string, company = tenant) =>
    scalar<{ status: string; title?: string }>(
      'select public.reserve_ai_visit_report($1,$2,$3) as result',
      [company, user, visit],
    )

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema app_private; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table public.tenants (id uuid primary key, can_write boolean not null,
        is_complimentary boolean not null, paid_user_id uuid);
      create table public.memberships (tenant_id uuid, user_id uuid, role text,
        primary key (tenant_id,user_id));
      create table public.service_visits (id uuid primary key, tenant_id uuid, title text,
        assigned_user_id uuid, work_team_id uuid, status text);
      create table public.work_team_members (tenant_id uuid, team_id uuid, user_id uuid,
        primary key (tenant_id,team_id,user_id));
      create function public.tenant_can_write(p_tenant uuid) returns boolean language sql stable as $$
        select coalesce((select can_write from public.tenants where id=p_tenant),false) $$;
      create function app_private.has_paid_company_ai(p_tenant uuid, p_user uuid)
        returns boolean language sql stable as $$
        select exists(select 1 from public.tenants where id=p_tenant and paid_user_id=p_user) $$;
    `)
    for (const migration of [
      '20261123221018_ai_access_reservations.sql',
      '20261124194446_ai_monthly_credits.sql',
      '20261130082225_visit_report_ai.sql',
      '20261202222000_mcp_field_report_access.sql',
    ]) {
      await db.exec(
        await readFile(new URL('../../supabase/migrations/' + migration, import.meta.url), 'utf8'),
      )
    }
    await db.query('insert into public.tenants values ($1,true,false,$3),($2,true,true,null)', [
      tenant,
      otherTenant,
      office,
    ])
    await db.query(
      "insert into public.memberships values ($1,$2,'user'),($1,$3,'user'),($1,$4,'admin'),($1,$5,'user')",
      [tenant, worker, teammate, office, unlicensed],
    )
    await db.query(
      `insert into public.service_visits values
       ($1,$5,'Revisión de bomba',$7,$8,'in_progress'),
       ($2,$5,'Parte de equipo',null,$8,'scheduled'),
       ($3,$5,'Parte cerrado',$7,$8,'completed'),
       ($4,$6,'Otro negocio',$7,$8,'scheduled')`,
      [individual, teamVisit, closed, foreign, tenant, otherTenant, worker, team],
    )
    await db.query('insert into public.work_team_members values ($1,$2,$3),($1,$2,$4),($1,$2,$5)', [
      tenant,
      team,
      worker,
      teammate,
      unlicensed,
    ])
    await db.query(
      "insert into app_private.ai_assignments values ($1,$2,true,now()+interval '1 day'),($1,$3,true,now()+interval '1 day')",
      [tenant, worker, teammate],
    )
  }, 30000)
  afterAll(() => db.close())

  it('permits only a signed-in licensed technician to authorize the field-only connector', async () => {
    await db.exec('begin')
    try {
      await db.exec('set local role authenticated')
      const allowed = async (user: string, company: string) => {
        await db.query("select set_config('test.uid', $1, true)", [user])
        return scalar<boolean>('select public.mcp_my_field_report_access($1) as result', [company])
      }
      expect(await allowed(worker, tenant)).toBe(true)
      expect(await allowed(worker, otherTenant)).toBe(false)
      expect(await allowed(office, tenant)).toBe(false)
      expect(await allowed(unlicensed, tenant)).toBe(false)
      expect(
        await scalar<boolean>(
          "select has_function_privilege('anon','public.mcp_my_field_report_access(uuid)','EXECUTE') as result",
          [],
        ),
      ).toBe(false)
    } finally {
      await db.exec('rollback')
    }
  })

  it('denies wrong tenants, other workers’ visits, closed visits and missing entitlement before usage', async () => {
    for (const result of [
      await reserve(worker, foreign),
      await reserve(worker, foreign, otherTenant),
      await reserve(teammate, individual),
      await reserve(worker, closed),
      await reserve(unlicensed, teamVisit),
    ]) {
      expect(result).toEqual({ status: 'forbidden' })
    }
    expect((await db.query('select requests from app_private.ai_monthly_usage')).rows).toEqual([])
  })

  it('authorizes both worker assignment types without granting office AI; shares the monthly counter', async () => {
    expect(await reserve(worker, individual)).toEqual({
      status: 'allowed',
      title: 'Revisión de bomba',
    })
    expect(await reserve(teammate, teamVisit)).toEqual({
      status: 'allowed',
      title: 'Parte de equipo',
    })
    expect(
      await scalar('select public.reserve_ai_request($1,$2,$3) as result', [
        tenant,
        worker,
        'estimate',
      ]),
    ).toBe('forbidden')
    expect(await reserve(office, individual)).toMatchObject({ status: 'allowed' })
    await db.query('update app_private.ai_monthly_usage set requests=499 where user_id=$1', [
      office,
    ])
    expect(
      await scalar('select public.reserve_ai_request($1,$2,$3) as result', [
        tenant,
        office,
        'estimate',
      ]),
    ).toBe('allowed')
    expect(await reserve(office, individual)).toEqual({ status: 'limit' })
  })

  it('allows only the current-user eligibility check from the browser and rechecks revocation', async () => {
    await db.query("select set_config('test.uid',$1,false)", [worker])
    await db.exec('set role authenticated')
    try {
      expect(
        await scalar('select public.ai_my_visit_report_access($1,$2) as result', [
          tenant,
          individual,
        ]),
      ).toBe(true)
      await expect(reserve(worker, individual)).rejects.toThrow(/permission denied/)
      await expect(
        scalar('select app_private.consume_ai_credit($1,$2) as result', [tenant, worker]),
      ).rejects.toThrow(/permission denied/)
    } finally {
      await db.exec('reset role')
    }
    await db.query('update app_private.ai_assignments set enabled=false where user_id=$1', [worker])
    expect(
      await scalar('select public.ai_my_visit_report_access($1,$2) as result', [
        tenant,
        individual,
      ]),
    ).toBe(false)
    expect(await reserve(worker, individual)).toEqual({ status: 'forbidden' })
  })
})
