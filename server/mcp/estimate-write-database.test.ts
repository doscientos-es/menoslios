import { readFileSync } from 'node:fs'

import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261210150334_mcp_create_estimate.sql', 'utf8')
const company = '10000000-0000-4000-8000-000000000001'
const other = '10000000-0000-4000-8000-000000000002'
const client = '10000000-0000-4000-8000-000000000003'
const estimate = '10000000-0000-4000-8000-000000000004'
const line = [
  { description: 'Instalación', kind: 'labor', unit: 'ud', quantity: 1, unitPriceCents: 5000 },
]

it('creates a complete draft atomically, enforces access and tolerates retries', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create type public.app_role as enum ('owner','admin');
      create function public.has_role(uuid, public.app_role[]) returns boolean language sql as $$ select $1 = '${company}'::uuid $$;
      create function public.ai_my_access(uuid) returns boolean language sql as $$ select true $$;
      create table public.tenants (id uuid primary key, default_deposit_percent numeric, default_estimate_design jsonb);
      create table public.clients (id uuid, tenant_id uuid, archived_at timestamptz);
      create table public.estimates (id uuid primary key, tenant_id uuid, client_id uuid, title text, status text, valid_until date, vat_rate numeric, document_format text, document_sections jsonb, document_design jsonb, clauses text, conversion_destination text, contract_billing_frequency text, automatic_contract boolean);
      create table public.estimate_lines (id uuid default gen_random_uuid(), tenant_id uuid, estimate_id uuid, position integer, description text, kind text, unit text, quantity numeric, unit_price_cents bigint);
      create table public.estimate_milestones (tenant_id uuid, estimate_id uuid, position integer, label text, percent numeric, invoice_on_acceptance boolean);
      insert into public.tenants values ('${company}',30,null),('${other}',30,null);
      insert into public.clients values ('${client}','${company}',null);
    `)
    await db.exec(migration)
    const call = (tenant: string, lines: unknown) =>
      db.query('select public.mcp_create_estimate_draft($1,$2,$3,$4,$5,$6,$7::jsonb)', [
        tenant,
        estimate,
        client,
        'Instalación',
        '2027-01-01',
        21,
        JSON.stringify(lines),
      ])
    await expect(call(other, line)).rejects.toThrow('Access denied')
    await expect(call(company, [{ ...line[0], unitPriceCents: -1 }])).rejects.toThrow(
      'Invalid estimate line',
    )
    expect((await db.query('select * from public.estimates')).rows).toHaveLength(0)
    await call(company, line)
    await call(company, line)
    await expect(call(company, [{ ...line[0], unitPriceCents: 6000 }])).rejects.toThrow(
      'Operation ID already used',
    )
    expect((await db.query('select * from public.estimates')).rows).toHaveLength(1)
    const rows = await db.query<{ id: string }>('select id from public.estimate_lines')
    expect(rows.rows).toHaveLength(1)
    const lineId = rows.rows[0]?.id
    if (!lineId) throw new Error('Missing line')
    const edit = (tenant: string, changes: object) =>
      db.query('select public.mcp_update_estimate_line($1,$2,$3,$4::jsonb)', [
        tenant,
        estimate,
        lineId,
        JSON.stringify(changes),
      ])
    await expect(edit(other, { unitPriceCents: 9000 })).rejects.toThrow('Access denied')
    await edit(company, { unitPriceCents: 9000 })
    expect(
      (
        await db.query<{ unit_price_cents: number }>(
          'select unit_price_cents from public.estimate_lines',
        )
      ).rows[0]?.unit_price_cents,
    ).toBe(9000)
    await db.query("update public.estimates set status = 'sent' where id = $1", [estimate])
    await expect(edit(company, { unitPriceCents: 1 })).rejects.toThrow('Draft unavailable')

    expect(
      (await db.query('select * from public.estimate_milestones order by position')).rows,
    ).toHaveLength(3)
  } finally {
    await db.close()
  }
})
