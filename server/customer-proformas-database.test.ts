import { readFileSync } from 'node:fs'

import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const migration = readFileSync(
  new URL('../supabase/migrations/20261214124213_customer_proformas.sql', import.meta.url),
  'utf8',
)
const replayMigration = readFileSync(
  new URL(
    '../supabase/migrations/20261214202400_customer_proforma_retry_intent.sql',
    import.meta.url,
  ),
  'utf8',
)
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
const args = (tenant = 1, client = 3, quote: number | null = 4, operation = 5) => [
  id(tenant),
  id(operation),
  id(client),
  quote ? id(quote) : null,
]
const prepare =
  "select public.prepare_customer_proforma($1,$2,$3,$4,null,'Anticipo',36300,21,null,'Transferencia','Pedido 10')"

it('isolates proformas per tenant and preserves snapshots, references and existing fiscal state', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create schema app_private;
      create schema auth;
      create role anon;
      create role authenticated;
      grant usage on schema auth to authenticated;
      create type public.app_role as enum ('owner', 'admin', 'editor');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor', true), '')::uuid $$;
      create function public.has_role(uuid, public.app_role[]) returns boolean language sql stable as $$
        select case when auth.uid() = '${id(10)}' then $1 = '${id(1)}' when auth.uid() = '${id(11)}' then $1 = '${id(2)}' end $$;
      create function public.company_onboarding_allows_workspace(uuid) returns boolean language sql stable as $$ select true $$;
      create function public.tenant_can_write(uuid) returns boolean language sql stable as $$ select true $$;
      create table public.tenants (id uuid primary key, legal_name text, name text, tax_id text,
        address text, postal_code text, city text, email text, logo_url text, brand_color text, next_invoice_number int default 8);
      create table public.clients (id uuid primary key, tenant_id uuid, name text, tax_id text,
        billing_address text, address text, billing_postal_code text, billing_city text, email text, archived_at timestamptz);
      create table public.estimates (id uuid primary key, tenant_id uuid, client_id uuid, status text, number text);
      create table public.estimate_milestones (id uuid primary key, tenant_id uuid, estimate_id uuid);
      create table public.invoices (id uuid);
      create table public.ledger_entries (id uuid);
      insert into public.tenants (id, name) values ('${id(1)}','Empresa A'),('${id(2)}','Empresa B');
      insert into public.clients (id, tenant_id, name) values ('${id(3)}','${id(1)}','Cliente A'),('${id(9)}','${id(2)}','Cliente B'),('${id(13)}','${id(1)}','Cliente C');
      insert into public.estimates values ('${id(4)}','${id(1)}','${id(3)}','sent','P-10');
    `)
    await db.exec(migration)
    await db.exec(`set role authenticated; set test.actor = '${id(10)}'`)
    // The first save was committed by the previous RPC but its response was lost.
    await db.query(prepare, args())
    await db.exec('reset role')
    await db.exec(replayMigration)
    await db.exec('set role authenticated')
    expect((await db.query(prepare, args())).rows).toEqual([{ prepare_customer_proforma: id(5) }])
    await expect(db.query(prepare, args(1, 13))).rejects.toMatchObject({ code: 'P0001' })
    await expect(db.query(prepare.replace('36300', '38400'), args())).rejects.toMatchObject({
      code: 'P0001',
    })
    await expect(db.query(prepare, args(1, 3, null))).rejects.toMatchObject({ code: 'P0001' })
    expect(
      (await db.query('select number, total_cents from public.customer_proformas')).rows,
    ).toEqual([{ number: 'PF-00001', total_cents: 36300 }])
    await db.query(prepare, args(1, 3, null, 6))
    await expect(db.query(prepare, args(1, 9, null, 8))).rejects.toMatchObject({ code: '22023' })
    await expect(
      db.exec('update public.customer_proformas set total_cents = 1'),
    ).rejects.toMatchObject({ code: '42501' })
    await db.exec(`reset role; update public.clients set name = 'Renamed'; set role authenticated`)
    expect(
      (
        await db.query(
          "select number, recipient->>'name' as name, estimate_number from public.customer_proformas order by number",
        )
      ).rows,
    ).toEqual([
      { number: 'PF-00001', name: 'Cliente A', estimate_number: 'P-10' },
      { number: 'PF-00002', name: 'Cliente A', estimate_number: null },
    ])
    await db.query('select public.cancel_customer_proforma($1,$2)', [id(1), id(5)])
    expect(
      (await db.query('select id from public.customer_proformas where cancelled_at is not null'))
        .rows,
    ).toEqual([{ id: id(5) }])
    await db.exec(`set test.actor = '${id(11)}'`)
    expect((await db.query('select id from public.customer_proformas')).rows).toEqual([])
    await expect(db.query(prepare, args())).rejects.toMatchObject({ code: '42501' })
    await db.query(prepare, args(2, 9, null))
    expect(
      (await db.query('select tenant_id, number from public.customer_proformas')).rows,
    ).toEqual([{ tenant_id: id(2), number: 'PF-00001' }])
    await db.exec(`set test.actor = '${id(12)}'`)
    await expect(db.query(prepare, args())).rejects.toMatchObject({ code: '42501' })
    await db.exec('reset role')
    const fiscal = await db.query(
      'select (select count(*)::int from public.invoices) as invoices, (select count(*)::int from public.ledger_entries) as payments, (select status from public.estimates) as estimate_status, (select max(next_invoice_number) from public.tenants) as invoice_sequence',
    )
    expect(fiscal.rows).toEqual([
      { invoices: 0, payments: 0, estimate_status: 'sent', invoice_sequence: 8 },
    ])
  } finally {
    await db.close()
  }
})
