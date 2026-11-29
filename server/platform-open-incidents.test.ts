import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const company = '10000000-0000-4000-8000-000000000001'
const other = '10000000-0000-4000-8000-000000000002'

type Row = { id: string; tenant_id: string | null; occurrences: number; reason: string }

describe('open-incident inbox policy', () => {
  const db = new PGlite()
  const as = (role: string, admin = false) =>
    db.exec(
      `reset role; select set_config('test.admin', '${admin ? 'yes' : 'no'}', false); set role ${role}`,
    )
  const report = (tenant: string | null = null, reason = 'upstream_http') =>
    db.query(
      "select public.platform_record_open_incident($1, 'ai_chat', 503::smallint, $2, 504::smallint, gen_random_uuid())",
      [tenant, reason],
    )
  const list = async (tenant: string | null = null, platformOnly = false) =>
    (
      await db.query<{ result: { rows: Row[] } }>(
        'select public.superadmin_open_incidents($1,$2,0) as result',
        [tenant, platformOnly],
      )
    ).rows[0]?.result.rows ?? []
  const resolve = async (id: string, count: number) =>
    (
      await db.query<{ removed: boolean }>(
        'select public.superadmin_resolve_open_incident($1,$2) as removed',
        [id, count],
      )
    ).rows[0]?.removed

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema app_private;
      create table public.tenants(id uuid primary key,name text);
      insert into public.tenants values ('${company}','Empresa ficticia'),('${other}','Otra');
      create function public.is_platform_superadmin() returns boolean language sql stable
        return current_setting('test.admin',true) = 'yes';
    `)
    await db.exec(
      await readFile(
        new URL(
          '../supabase/migrations/20261129002732_platform_open_incidents.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
  }, 30_000)
  afterAll(() => db.close())

  it('blocks public, tenant and direct-table access; publisher cannot read or resolve', async () => {
    for (const role of ['anon', 'authenticated']) {
      await as(role)
      await expect(report(company)).rejects.toMatchObject({ code: '42501' })
      await expect(list(company)).rejects.toMatchObject({ code: '42501' })
      await expect(resolve(company, 1)).rejects.toMatchObject({ code: '42501' })
    }
    await as('authenticated', true)
    await expect(report(company)).rejects.toMatchObject({ code: '42501' })
    await expect(
      db.exec('select * from app_private.platform_open_incidents'),
    ).rejects.toMatchObject({ code: '42501' })
    await as('service_role')
    await expect(list()).rejects.toMatchObject({ code: '42501' })
    await expect(resolve(company, 1)).rejects.toMatchObject({ code: '42501' })
    await expect(report(company, 'arbitrary text or PII')).rejects.toMatchObject({ code: '23514' })
  })

  it('groups final failures, isolates companies and leaves only open records', async () => {
    await as('service_role')
    await report(company)
    await report(company)
    await report(other)
    await report()
    await report()
    await as('authenticated', true)
    const [initial] = await list(company)
    expect(initial).toMatchObject({ occurrences: 2, tenant_id: company })
    expect(await list(other)).toMatchObject([{ occurrences: 1, tenant_id: other }])
    expect(await list(null, true)).toMatchObject([{ occurrences: 2, tenant_id: null }])
    if (!initial) throw new Error('Missing fixture')
    await as('service_role')
    await report(company)
    await as('authenticated', true)
    expect(await resolve(initial.id, 2)).toBe(false)
    expect(await resolve(initial.id, 3)).toBe(true)
    expect(await list(company)).toEqual([])
    await as('service_role')
    await report(company)
    await as('authenticated', true)
    expect((await list(company))[0]).toMatchObject({ occurrences: 1, tenant_id: company })
    expect((await list(company))[0]?.id).not.toBe(initial.id)
  })
})
