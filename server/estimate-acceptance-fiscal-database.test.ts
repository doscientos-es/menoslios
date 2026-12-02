import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'

const db = new PGlite()
const id = (n: number) => `97700000-0000-4000-8000-${String(n).padStart(12, '0')}`
const fiscal = {
  name: 'Trying to overwrite the name',
  taxId: 'DEMO-IDENTIFIER',
  address: 'Fiscal address fixture',
  postalCode: '08300',
  city: 'Mataró',
}
const signature = [
  [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
]
const migration = (name: string) =>
  readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8')

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema app_private; create schema auth;
    create type public.app_role as enum('owner','admin','editor','worker');
    create function auth.uid() returns uuid language sql stable return nullif(current_setting('app.user', true),'')::uuid;
    create function public.has_role(t uuid, roles public.app_role[]) returns boolean language sql stable
      return t='${id(1)}' and auth.uid()='${id(2)}' and 'owner'=any(roles);
    create function public.tenant_can_write(t uuid) returns boolean language sql stable return t='${id(1)}';
    create table public.clients (id uuid primary key,tenant_id uuid not null,name text not null,
      tax_id text not null default '', address text not null default '', billing_address text not null default '');
    create table public.estimates (id uuid primary key, tenant_id uuid not null, client_id uuid not null,
      status text not null default 'sent', public_token uuid unique not null, valid_until date not null default current_date+10,
      responded_at timestamptz, responded_signature jsonb, responded_by text,unique(id,tenant_id));
    create table public.service_locations (id uuid primary key default gen_random_uuid(),tenant_id uuid not null,
      client_id uuid not null,name text not null,kind text not null,address text not null,postal_code text not null default '',
      city text not null default '',active boolean not null default true);
    create table public.estimate_publications (estimate_id uuid not null, tenant_id uuid not null, snapshot jsonb);
    create table public.work_orders (id uuid primary key default gen_random_uuid(),tenant_id uuid not null,
      client_id uuid not null,origin_estimate_id uuid,location_id uuid);
  `)
  const legacy = await migration('20261027142226_manual_estimate_acceptance')
  await db.exec(legacy.split('-- The conversion command', 1).join(''))
  await db.exec(await migration('20261202153000_estimate_acceptance_fiscal'))
  await db.exec(await migration('20261202153001_enable_estimate_acceptance_fiscal_guard'))
  await db.exec(`
    insert into public.clients(id,tenant_id,name,address)
      values ('${id(10)}','${id(1)}','Client fiscal name','Service address fixture'),
      ('${id(11)}','${id(1)}','Office client',''),
      ('${id(12)}','${id(9)}','Other tenant client','');
    insert into public.estimates(id,tenant_id,client_id,public_token)
      values ('${id(20)}','${id(1)}','${id(10)}','${id(30)}'),
      ('${id(21)}','${id(1)}','${id(10)}','${id(31)}'),
      ('${id(22)}','${id(1)}','${id(11)}','${id(32)}'),
      ('${id(23)}','${id(9)}','${id(12)}','${id(33)}');
    insert into public.estimate_publications select id,tenant_id,'{"client":{"address":"Published service address"}}'::jsonb from public.estimates;
    insert into public.service_locations(id,tenant_id,client_id,name,kind,address,postal_code,city)
      values ('${id(40)}','${id(1)}','${id(11)}','Existing service centre','both','Known address','08001','Barcelona');
  `)
}, 90_000)

afterAll(() => db.close())

function accept(token: string, fields: object) {
  return db.query('select public.accept_public_estimate_with_fiscal($1,$2,$3,$4)', [
    token,
    'Signer Fixture',
    JSON.stringify(signature),
    JSON.stringify(fields),
  ])
}

it('asks for only missing keys, rolls back incomplete submissions and creates one service centre', async () => {
  const view = await db.query('select public.public_estimate_fiscal_requirements($1) as required', [
    id(30),
  ])
  expect(view.rows).toEqual([{ required: ['taxId', 'address', 'postalCode', 'city'] }])
  await expect(accept(id(30), { taxId: fiscal.taxId })).rejects.toMatchObject({ code: 'P0422' })
  expect((await db.query('select tax_id from public.clients where id=$1', [id(10)])).rows).toEqual([
    { tax_id: '' },
  ])
  await accept(id(30), fiscal)
  const client = await db.query(
    'select name, tax_id, billing_address, billing_postal_code, billing_city from public.clients where id=$1',
    [id(10)],
  )
  expect(client.rows).toEqual([
    {
      name: 'Client fiscal name',
      tax_id: fiscal.taxId,
      billing_address: fiscal.address,
      billing_postal_code: fiscal.postalCode,
      billing_city: fiscal.city,
    },
  ])
  await accept(id(31), {})
  const locations = await db.query<{
    id: string
    name: string
    address: string
    postal_code: string
  }>('select id,name,address,postal_code from public.service_locations where client_id=$1', [
    id(10),
  ])
  expect(locations.rows).toHaveLength(1)
  expect(locations.rows[0]).toMatchObject({
    name: 'Centro principal',
    address: 'Published service address',
    postal_code: '',
  })
  const created = await db.query(
    'insert into public.work_orders (tenant_id,client_id,origin_estimate_id) values ($1,$2,$3) returning location_id',
    [id(1), id(10), id(20)],
  )
  expect(created.rows).toEqual([{ location_id: locations.rows[0]?.id }])
})

it('preserves the existing billing/service centre, protects tenant selection and keeps manual retries idempotent', async () => {
  await db.query("select set_config('app.user',$1,false)", [id(2)])
  await db.exec('set role authenticated')
  try {
    await expect(
      db.query('select public.estimate_acceptance_fiscal_requirements($1,$2)', [id(9), id(23)]),
    ).rejects.toMatchObject({ code: '42501' })
    const requirements = await db.query(
      'select public.estimate_acceptance_fiscal_requirements($1,$2) as required',
      [id(1), id(22)],
    )
    expect(requirements.rows).toEqual([{ required: ['taxId'] }])
    const args = [
      id(1),
      id(22),
      id(43),
      'Office Fixture',
      'Acceptance recorded with written evidence',
      JSON.stringify({ taxId: 'FIXTURE' }),
    ]
    const first = await db.query(
      'select public.accept_estimate_manually_with_fiscal($1,$2,$3,$4,$5,$6)',
      args,
    )
    const retry = await db.query(
      'select public.accept_estimate_manually_with_fiscal($1,$2,$3,$4,$5,$6)',
      args,
    )
    expect(retry.rows).toEqual(first.rows)
    await expect(accept(id(33), fiscal)).rejects.toMatchObject({ code: '42501' })
  } finally {
    await db.exec('reset role')
  }
  expect(
    (await db.query('select id,address from public.service_locations where client_id=$1', [id(11)]))
      .rows,
  ).toEqual([{ id: id(40), address: 'Known address' }])
})

it('prevents a legacy status update from bypassing the fiscal requirement', async () => {
  await expect(
    db.query("update public.estimates set status='accepted' where id=$1", [id(23)]),
  ).rejects.toMatchObject({ code: 'P0422' })
  expect(
    (await db.query('select status from public.estimates where id=$1', [id(23)])).rows,
  ).toEqual([{ status: 'sent' }])
})
