import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'

const db = new PGlite()
const owner = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'

const migration = (name: string) =>
  readFile(new URL(`../../../supabase/${name}`, import.meta.url), 'utf8')

beforeAll(async () => {
  await db.exec(await migration('tests/fixtures/guided-company-onboarding.sql'))
  await db.exec(await migration('migrations/20261126185711_guided_company_onboarding.sql'))
  // Reuse the production price calculator without unrelated constraint updates.
  const source = await migration('migrations/20261130191016_extend_billing_seat_capacity.sql')
  await db.exec(
    source.slice(
      source.indexOf('create or replace function public.billing_catalog_net'),
      source.indexOf('create or replace function public.reserve_onboarding_payment'),
    ),
  )
  await db.exec('create table public.platform_superadmins (user_id uuid primary key)')
  await db.exec(await migration('migrations/20261201092259_redsys_onboarding_sandbox.sql'))
}, 30000)

afterAll(() => db.close())

it('checks owner, quote and result while leaving live billing and workspace access unchanged', async () => {
  async function value(sql: string, values: unknown[] = []) {
    return (await db.query<{ value: unknown }>(sql, values)).rows[0]?.value
  }
  await value("select set_config('test.uid',$1,false) as value", [owner])
  const tenant = await value("select public.create_company('Sandbox') as value")
  const state = (actor = owner) =>
    value('select public.redsys_onboarding_test_status($1,$2) as value', [tenant, actor])
  const reserve = (amount: number, order = '1234ABCD1234', actor = owner) =>
    value(
      "select public.reserve_redsys_onboarding_test($1,$2,$3,'month',1,$4,array['workers']) as value",
      [tenant, actor, order, amount],
    )
  const confirm = (order: string, amount: number, success: boolean) =>
    value('select public.confirm_redsys_onboarding_test($1,$2,$3) as value', [
      order,
      amount,
      success,
    ])

  expect(await state()).toBeNull()
  await db.query('insert into public.platform_superadmins values ($1), ($2)', [owner, other])
  expect(await state()).toBe('ready')
  expect(await state(other)).toBeNull()
  await expect(reserve(5300, '1234ABCD1234', other)).rejects.toThrow('empresa nueva')
  await expect(reserve(5299)).rejects.toThrow('precio ha cambiado')
  await db.exec('set role authenticated')
  await expect(reserve(5300)).rejects.toThrow('permission denied')
  await expect(confirm('1234ABCD1234', 5300, true)).rejects.toThrow('permission denied')
  await db.exec('set role service_role')
  expect(await reserve(5300)).toBe(5300)
  expect(await state()).toBe('pending')
  await expect(reserve(5300, '1234ABCD1235')).rejects.toThrow('prueba pendiente')
  expect(await confirm('1234ABCD1234', 5299, true)).toBe(false)
  expect(await confirm('1234ABCD1234', 5300, false)).toBe(true)
  expect(await state()).toBe('failed')
  expect(await reserve(5300, '1234ABCD1235')).toBe(5300)
  expect(await confirm('1234ABCD1234', 5300, true)).toBe(false)
  expect(await confirm('1234ABCD1235', 5300, true)).toBe(true)
  expect(await confirm('1234ABCD1235', 5300, false)).toBe(false)
  expect(await state()).toBe('succeeded')
  await db.exec('reset role')

  expect(await value('select count(*)::int as value from public.billing_payments')).toBe(0)
  expect(await value('select count(*)::int as value from public.tenant_modules')).toBe(0)
  expect(await value('select public.tenant_can_write($1) as value', [tenant])).toBe(false)
  expect(
    await value("select public.company_onboarding_status($1)->>'stage' as value", [tenant]),
  ).toBe('selection')
  await db.query(
    "update app_private.company_onboarding set sandbox_status = 'pending', sandbox_expires_at = now() - interval '1 minute' where tenant_id=$1",
    [tenant],
  )
  expect(await state()).toBe('expired')
})
