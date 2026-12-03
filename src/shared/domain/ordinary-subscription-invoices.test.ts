import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const tenant = '10000000-0000-4000-8000-000000000001'
const owner = '10000000-0000-4000-8000-000000000002'
const member = '10000000-0000-4000-8000-000000000003'
const admin = '10000000-0000-4000-8000-000000000004'
const id = (index: number) => `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const issuer = {
  legal_name: 'Doscientos Prueba SL',
  tax_id: 'B12345678',
  street: 'Calle Emisor',
  postal_code: '08001',
  city: 'Barcelona',
  province: 'Barcelona',
  series: 'ML-ORD',
  corrective_series: 'ML-OR',
}
const db = new PGlite()
const sql = (name: string) => readFile(new URL(`../../../${name}`, import.meta.url), 'utf8')
const one = async <T>(query: string, params: unknown[] = []) =>
  (await db.query<{ result: T }>(query, params)).rows[0]?.result
const assume = async (user: string) => {
  await db.exec('set role authenticated')
  await db.query("select set_config('test.uid',$1,false)", [user])
}
const reserve = async (index: number, status: 'succeeded' | 'failed') => {
  const order = `9999ORD${index}`
  await db.query("select set_config('app.abaco_invoice_reservation',$1,false)", [order])
  await db.query(
    "insert into public.billing_payments values ($1,$2,$3,'pending',null,'first','standard','month',3400,4114,21,null,null,null)",
    [id(index), tenant, order],
  )
  await db.query('update public.billing_payments set status=$1, settled_at=now() where id=$2', [
    status,
    id(index),
  ])
}
const issuerSql =
  'update app_private.platform_invoice_issuer set ordinary_enabled=$1, profile=$2::jsonb'

describe('ordinary subscription issuance and access', () => {
  beforeAll(async () => {
    for (const path of [
      'supabase/tests/fixtures/ordinary-subscription-invoices.sql',
      'supabase/migrations/20261118213552_subscription_invoice_handoff.sql',
      'supabase/migrations/20261122220110_platform_invoice_issuer.sql',
      'supabase/migrations/20261201095600_subscription_declared_territory.sql',
      'supabase/migrations/20261201215000_ordinary_subscription_invoices.sql',
    ]) {
      await db.exec(await sql(path))
    }
    await db.query('insert into public.tenants (id) values ($1)', [tenant])
    await db.query(
      "insert into public.memberships (tenant_id,user_id,role) values ($1,$2,'owner'),($1,$3,'worker')",
      [tenant, owner, member],
    )
    await db.query(
      "insert into public.subscription_billing_profiles values ($1,'Empresa de prueba','B87654321','Calle Cliente','08001','Barcelona','Barcelona','cliente@example.test','mainland')",
      [tenant],
    )
  })

  afterAll(() => db.close())

  it('preserves old invoices and atomically allocates new numbers only for settled orders', async () => {
    expect(await one('select public.ordinary_subscription_mode() result')).toBe('legacy')
    await reserve(1, 'succeeded')
    await db.query(issuerSql, [true, { ...issuer, series: 'ML-SUS' }])
    expect(await one('select public.ordinary_subscription_mode() result')).toBe('unconfigured')
    await expect(reserve(2, 'succeeded')).rejects.toThrow('no está configurada')
    await db.query(issuerSql, [true, issuer])
    expect(await one('select public.ordinary_subscription_mode() result')).toBe('ready')
    await expect(
      db.query(
        "select public.reserve_onboarding_payment_in_mode($1,null,'9999TEST',$2,null,null,null,null,'legacy')",
        [tenant, owner],
      ),
    ).rejects.toThrow('ha cambiado')
    await reserve(2, 'succeeded')
    await reserve(3, 'failed')
    await reserve(4, 'succeeded')

    const legacy = await db.query(
      'select payment_id from public.claim_subscription_invoice_handoff()',
    )
    expect(legacy.rows).toEqual([{ payment_id: id(1) }])
    expect(
      await one(
        "select recipient ? 'declared_territory' result from app_private.subscription_invoice_handoffs where payment_id = $1",
        [id(1)],
      ),
    ).toBe(false)
    expect(
      (await db.query('select payment_id from public.claim_subscription_invoice_handoff()')).rows,
    ).toHaveLength(0)
    await db.query(issuerSql, [false, { ...issuer, legal_name: 'Otro emisor' }])
    await db.query("update public.subscription_billing_profiles set legal_name='Otro cliente'")
    expect(await one('select public.issue_next_ordinary_subscription_invoice() result')).toBe(true)
    expect(await one('select public.issue_next_ordinary_subscription_invoice() result')).toBe(true)
    expect(await one('select public.issue_next_ordinary_subscription_invoice() result')).toBe(false)
    const issued = await db.query<{ invoice_number: string; issue_date: string }>(
      "select p.invoice_number, q.ordinary_issue_date::text issue_date from public.billing_payments p join app_private.subscription_invoice_handoffs q on q.payment_id = p.id where p.invoice_status='issued' order by p.invoice_number",
    )
    expect(issued.rows.map(({ invoice_number }) => invoice_number.slice(-6))).toEqual([
      '000001',
      '000002',
    ])
    await assume(owner)
    expect(
      await one('select public.read_ordinary_subscription_invoice($1) result', [id(2)]),
    ).toMatchObject({
      type: 'ordinary',
      issuer: { legal_name: issuer.legal_name },
      recipient: { legal_name: 'Empresa de prueba' },
      netCents: 3400,
      vatCents: 714,
      totalCents: 4114,
    })
    expect(
      await one('select public.read_ordinary_subscription_invoice($1) result', [id(3)]),
    ).toBeNull()
    await expect(
      one('select public.issue_next_ordinary_subscription_invoice() result'),
    ).rejects.toThrow('permission denied')
    await db.exec('reset role')

    await assume(member)
    expect(
      await one('select public.read_ordinary_subscription_invoice($1) result', [id(2)]),
    ).toBeNull()
    await expect(
      db.query(
        'select public.export_ordinary_subscription_invoices(current_date-1,current_date+1)',
      ),
    ).rejects.toThrow('No autorizado')
    await db.exec('reset role')

    await assume(admin)
    const issueDates = issued.rows.map(({ issue_date }) => issue_date).sort()
    const exported = await db.query(
      'select public.export_ordinary_subscription_invoices($1::date,$2::date+1)',
      [issueDates[0], issueDates.at(-1)],
    )
    expect(exported.rows).toHaveLength(2)
    await db.exec('reset role')
  })
})
