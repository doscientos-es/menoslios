import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const tenantA = '50000000-0000-4000-8000-000000000001'
const tenantB = '50000000-0000-4000-8000-000000000002'
const admin = '50000000-0000-4000-8000-000000000003'
const viewer = '50000000-0000-4000-8000-000000000004'

describe('catalogue reference guards', () => {
  const db = new PGlite()
  const as = async (user: string) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
    await db.exec('set role authenticated')
  }
  const migrate = async (file: string) =>
    db.exec(await readFile(new URL(`../supabase/migrations/${file}.sql`, import.meta.url), 'utf8'))
  const create = (tenant: string, name: string, sku: string, legacy = false) =>
    db.query<{ id: string; sku: string; sku_legacy: boolean }>(
      "insert into public.catalog_items(tenant_id,name,sku,sku_legacy,kind) values ($1,$2,$3,$4,'material') returning id,sku,sku_legacy",
      [tenant, name, sku, legacy],
    )

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema app_private;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable
        return nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    `)
    for (const file of [
      '20261013204701_auth_roles',
      '20261013204718_business_schema',
      '20261013204733_business_rls',
    ])
      await migrate(file)
    await db.exec(`
      grant select, insert, update, delete on public.catalog_items to authenticated;
      insert into auth.users (id,email) values ('${admin}','catalog-admin@example.test'),('${viewer}','catalog-viewer@example.test');
      insert into public.tenants (id,name) values ('${tenantA}','A'),('${tenantB}','B');
      insert into public.memberships (tenant_id,user_id,role) values
        ('${tenantA}','${admin}','admin'),('${tenantA}','${viewer}','viewer');
      insert into public.catalog_items (tenant_id,name,sku,kind) values
        ('${tenantA}','Historical blank','','material'),('${tenantA}','First historical',' RF-OLD ','material'),
        ('${tenantA}','Second historical','rf-old','material'),('${tenantB}','Other company','KEEP','material');
    `)
    await migrate('20261130165836_catalog_reference_guards')
  }, 30_000)

  afterAll(() => db.close())

  it('keeps historical blanks, duplicates and exact references; edits without a reference change still work', async () => {
    await as(admin)
    const historical = await db.query<{ sku: string; sku_legacy: boolean }>(
      'select sku,sku_legacy from public.catalog_items order by name',
    )
    expect(historical.rows).toEqual([
      { sku: ' RF-OLD ', sku_legacy: true },
      { sku: '', sku_legacy: true },
      { sku: 'rf-old', sku_legacy: true },
    ])
    await expect(
      db.query(
        "update public.catalog_items set unit_price_cents=300, sku_legacy=false where name='Historical blank' returning sku,sku_legacy",
      ),
    ).resolves.toMatchObject({ rows: [{ sku: '', sku_legacy: true }] })
    await expect(create(tenantA, 'Duplicate legacy', 'rf-old')).rejects.toMatchObject({
      code: '23505',
    })
  })

  it('claims nonblank references atomically, preserving supplied case and blocking mixed-case duplicates', async () => {
    await as(admin)
    const one = (await create(tenantA, 'Manual', ' Mat-01 ', true)).rows[0]
    expect(one).toMatchObject({ sku: 'Mat-01', sku_legacy: false })
    await expect(create(tenantA, 'Collision', 'mat-01')).rejects.toMatchObject({ code: '23505' })
    await expect(
      db.query(`insert into public.catalog_items (tenant_id,name,sku,kind) values
        ('${tenantA}', 'Atomic A', 'NEW-77', 'material'),
        ('${tenantA}', 'Atomic B', 'new-77', 'material')`),
    ).rejects.toMatchObject({ code: '23505' })
    expect(
      (await db.query("select id from public.catalog_items where name like 'Atomic%'")).rows,
    ).toEqual([])
    await expect(create(tenantB, 'Forbidden', 'Mat-77')).rejects.toMatchObject({
      code: '42501',
    })
    await db.exec('reset role')
    await expect(create(tenantB, 'Tenant B same code', 'Mat-01')).resolves.toMatchObject({
      rows: [{ sku: 'Mat-01' }],
    })
  })

  it('allows a retry on the same row IDs without suppressing a reference collision', async () => {
    await as(admin)
    const row = (await create(tenantA, 'Imported once', 'IMPORT-01')).rows[0]
    if (!row) throw new Error('Expected imported row')
    const retry = await db.query(
      "insert into public.catalog_items (id,tenant_id,name,sku,kind) values ($1,$2,'Imported once',$3,'material') on conflict (id) do nothing returning id",
      [row.id, tenantA, row.sku],
    )
    expect(retry.rows).toEqual([])
    await expect(
      db.query(
        "insert into public.catalog_items (tenant_id,name,sku,kind) values ($1,'Not the same row',$2,'material') on conflict (id) do nothing",
        [tenantA, row.sku],
      ),
    ).rejects.toMatchObject({ code: '23505' })
  })

  it('fills missing references from older clients, and allows correcting a reference without changing its ID', async () => {
    await as(admin)
    const generated = (await create(tenantA, 'Old import', ' \t\n ')).rows[0]
    expect(generated?.sku).toMatch(/^ML-[0-9A-F]{16}$/)
    if (!generated) throw new Error('Expected generated reference')
    const change = await db.query(
      'update public.catalog_items set sku=$1 where id=$2 returning id,sku',
      ['Correct-01', generated.id],
    )
    expect(change.rows).toEqual([{ id: generated.id, sku: 'Correct-01' }])
    await expect(
      db.query("update public.catalog_items set sku='' where id=$1", [generated.id]),
    ).rejects.toMatchObject({ code: '23514' })
    await as(viewer)
    await expect(
      db.query("update public.catalog_items set sku='Forbidden-01' where id=$1 returning id", [
        generated.id,
      ]),
    ).resolves.toMatchObject({ rows: [] })
  })
})
