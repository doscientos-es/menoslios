import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'

const tenant = '50000000-0000-4000-8000-000000000001'
const otherTenant = '50000000-0000-4000-8000-000000000002'
const admin = '50000000-0000-4000-8000-000000000003'
const viewer = '50000000-0000-4000-8000-000000000004'
const colors = '50000000-0000-4000-8000-000000000005'
const otherColor = '50000000-0000-4000-8000-000000000006'
const item = '50000000-0000-4000-8000-000000000007'
const secondItem = '50000000-0000-4000-8000-000000000008'

const db = new PGlite()
async function asUser(user: string) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('set role authenticated')
}
const importRows = (rows: object[], company = tenant) =>
  db.query('select public.apply_catalog_import($1, $2)', [company, JSON.stringify(rows)])

const demo = {
  id: item,
  sku: 'DEMO-01',
  name: 'Cerámica demo',
  kind: 'material',
  category: '',
  unit: 'ud',
  unit_price_cents: null,
  custom_attributes: { [colors]: ['Taupe', 'Marfil'] },
  is_update: false,
}

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema app_private;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable
      return nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    create function public.company_onboarding_allows_workspace(company uuid) returns boolean language sql stable
      return current_setting('catalog.fixture.blocked_company', true) is distinct from company::text;
    create function public.require_active_plan() returns trigger language plpgsql
    as $$
    begin
      if current_user = 'authenticated' and current_setting('catalog.fixture.expired_company', true) = new.tenant_id::text then
        raise exception 'Plan inactivo' using errcode = 'P0402';
      end if;
      return new;
    end;
    $$;
  `)
  for (const migration of [
    '20261013204701_auth_roles',
    '20261013204718_business_schema',
    '20261013204733_business_rls',
    '20261130165836_catalog_reference_guards',
    '20261201085047_catalog_optional_unit_price',
    '20261202143500_catalog_custom_attributes',
  ]) {
    await db.exec(
      await readFile(new URL(`../supabase/migrations/${migration}.sql`, import.meta.url), 'utf8'),
    )
  }
  await db.exec(`
    grant select, insert, update, delete on public.catalog_items to authenticated;
    insert into auth.users (id,email) values ('${admin}','admin@example.test'), ('${viewer}','viewer@example.test');
    insert into public.tenants (id,name) values ('${tenant}','Demo'), ('${otherTenant}','Other');
    insert into public.memberships (tenant_id,user_id,role) values
      ('${tenant}','${admin}','admin'), ('${tenant}','${viewer}','viewer');
    insert into public.catalog_attribute_definitions(id,tenant_id,label,value_type) values
      ('${otherColor}','${otherTenant}','Other color','list');
  `)
}, 90_000)

afterAll(() => db.close())

it('supports tenant-scoped definitions and transactional, revision-checked imports', async () => {
  await asUser(admin)
  await db.query(
    "insert into public.catalog_attribute_definitions(id,tenant_id,label,value_type) values ($1,$2,'Colores','list')",
    [colors, tenant],
  )
  expect((await db.query('select id from public.catalog_attribute_definitions')).rows).toEqual([
    { id: colors },
  ])

  // An invalid second row rolls back the first operation.
  await expect(
    importRows([
      demo,
      { ...demo, id: secondItem, sku: 'DEMO-02', custom_attributes: { [colors]: false } },
    ]),
  ).rejects.toMatchObject({ code: '23514' })
  expect((await db.query('select id from public.catalog_items')).rows).toEqual([])
  await expect(
    importRows([{ ...demo, custom_attributes: { [otherColor]: ['Marfil'] } }]),
  ).rejects.toMatchObject({ code: '23514' })
  await importRows([demo])
  await importRows([demo])
  expect(
    (await db.query('select custom_attributes, unit_price_cents from public.catalog_items')).rows,
  ).toEqual([{ custom_attributes: demo.custom_attributes, unit_price_cents: null }])

  const revision = (
    await db.query<{ updated_at: string }>('select updated_at::text from public.catalog_items')
  ).rows[0]?.updated_at
  const update = {
    ...demo,
    is_update: true,
    expected_revision: revision,
    name: 'Actualizado',
    custom_attributes: {},
  }
  await importRows([update])
  await importRows([update])
  expect((await db.query('select name, custom_attributes from public.catalog_items')).rows).toEqual(
    [{ name: 'Actualizado', custom_attributes: demo.custom_attributes }],
  )
  await expect(importRows([{ ...update, name: 'Cambio obsoleto' }])).rejects.toMatchObject({
    code: '40001',
  })
  await expect(importRows([demo], otherTenant)).rejects.toMatchObject({ code: '42501' })

  await db.query("select set_config('catalog.fixture.blocked_company', $1, false)", [tenant])
  expect((await db.query('select id from public.catalog_attribute_definitions')).rows).toEqual([])
  await expect(importRows([demo])).rejects.toMatchObject({ code: '42501' })
  await db.exec("select set_config('catalog.fixture.blocked_company', '', false)")

  await db.query("select set_config('catalog.fixture.expired_company', $1, false)", [tenant])
  expect((await db.query('select id from public.catalog_attribute_definitions')).rows).toEqual([
    { id: colors },
  ])
  await expect(
    db.query(
      "insert into public.catalog_attribute_definitions(tenant_id,label,value_type) values ($1,'No','text')",
      [tenant],
    ),
  ).rejects.toMatchObject({ code: 'P0402' })
  await db.exec("select set_config('catalog.fixture.expired_company', '', false)")

  await asUser(viewer)
  expect((await db.query('select id from public.catalog_attribute_definitions')).rows).toEqual([
    { id: colors },
  ])
  await expect(
    db.query(
      "insert into public.catalog_attribute_definitions(tenant_id,label,value_type) values ($1,'No','text')",
      [tenant],
    ),
  ).rejects.toMatchObject({ code: '42501' })
  await expect(importRows([demo])).rejects.toMatchObject({ code: '42501' })
})
