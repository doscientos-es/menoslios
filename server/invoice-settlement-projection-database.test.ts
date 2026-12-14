import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/** A: cobrada y vencida · B: cobro parcial, correo aceptado, vencida · C: sin cobro, vigente. */
describe('invoice settlement projection', () => {
  const db = new PGlite()
  const ids = (sql: string) =>
    db.query<{ id: string }>(`select id from public.invoices where ${sql} order by id`)
  beforeAll(async () => {
    await db.exec(`
      create table public.invoices (
        id text primary key, total_cents bigint not null, paid_cents bigint not null default 0,
        due_date date not null, email_accepted_at timestamptz, tenant_id uuid default gen_random_uuid(),
        status text not null default 'issued'
      );
    `)
    await db.exec(
      await readFile(
        new URL(
          '../supabase/migrations/20261213205230_invoice_settlement_projection.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    await db.exec(`
      insert into public.invoices (id, total_cents, paid_cents, due_date, email_accepted_at) values
        ('A', 10000, 10000, '2026-12-10', null),
        ('B', 10000, 4000, '2026-12-10', '2026-12-01'),
        ('C', 10000, 0, '2026-12-20', null),
        ('D', 0, 0, '2026-12-10', null);
    `)
  })
  afterAll(() => db.close())

  it('derives the settlement state like the application mapper', async () => {
    const { rows } = await db.query<{ id: string; settlement_status: string }>(
      'select id, settlement_status from public.invoices order by id',
    )
    expect(rows).toEqual([
      { id: 'A', settlement_status: 'paid' },
      { id: 'B', settlement_status: 'sent' },
      { id: 'C', settlement_status: 'issued' },
      { id: 'D', settlement_status: 'issued' },
    ])
  })

  it('keeps paid invoices out of pending and overdue collections', async () => {
    expect((await ids('outstanding_cents > 0')).rows.map((r) => r.id)).toEqual(['B', 'C'])
    expect(
      (await ids("outstanding_cents > 0 and due_date < '2026-12-13'")).rows.map((r) => r.id),
    ).toEqual(['B'])
  })

  it('recalculates after the last payment is registered', async () => {
    await db.exec("update public.invoices set paid_cents = 10000 where id = 'B'")
    expect((await ids("settlement_status = 'paid'")).rows.map((r) => r.id)).toEqual(['A', 'B'])
    expect((await ids('outstanding_cents > 0')).rows.map((r) => r.id)).toEqual(['C'])
  })
})
