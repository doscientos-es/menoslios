import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

describe('supplier invoice migration', () => {
  const db = new PGlite()
  const uuid = (id: number) => '00000000-0000-4000-8000-' + String(id).padStart(12, '0')
  const tenant = uuid(1)
  const otherTenant = uuid(2)
  const supplier = uuid(3)
  const office = uuid(4)
  const worker = uuid(5)
  const invoice = uuid(6)
  const dates = [
    { date: '2026-12-20', amountCents: 5000 },
    { date: '2027-01-15', amountCents: 18100 },
  ]
  const document = {
    supplierId: supplier,
    taxId: 'ESB12345678',
    number: 'A/2026-1',
    concept: 'Material',
    issueDate: '2026-12-01',
    accountingDate: '2026-12-02',
    totalCents: 23100,
    taxes: [
      { rate: 21, baseCents: 10000, vatCents: 2100 },
      { rate: 10, baseCents: 10000, vatCents: 1000 },
    ],
    terms: dates,
    taxTreatment: 'ordinary-eur',
  }

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema storage;
      grant usage on schema auth,storage to authenticated;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create type public.app_role as enum ('owner', 'admin', 'editor');
      create function public.has_role(target uuid, public.app_role[]) returns boolean language sql as $$
        select target = '${tenant}'::uuid and auth.uid() = '${office}'::uuid
      $$;
      create function public.tenant_can_write(uuid) returns boolean language sql as $$ select true $$;
      create table public.tenants (id uuid primary key, name text not null, tax_id text not null);
      create table public.suppliers (id uuid primary key, tenant_id uuid, name text, unique (id,tenant_id));
      create table public.estimates (id uuid primary key, tenant_id uuid);
      create table public.ledger_entries (
        id uuid primary key default gen_random_uuid(), tenant_id uuid, kind text, amount_cents bigint, vat_rate numeric,
        entry_date date, concept text, estimate_id uuid, category text not null default '', updated_at timestamptz,
        unique (id,tenant_id)
      );
      create table public.work_orders (id uuid, tenant_id uuid);
      create table public.service_contracts (id uuid, tenant_id uuid);
      create table public.work_cost_entries (id uuid, tenant_id uuid, work_order_id uuid, reversal_of uuid, signed_total_cost_cents bigint);
      create table public.contract_cost_entries (id uuid, tenant_id uuid, contract_id uuid, reversal_of uuid, signed_total_cost_cents bigint);
      create table public.ledger_expense_allocations (
        id uuid default gen_random_uuid(), tenant_id uuid, ledger_entry_id uuid, work_order_id uuid,
        contract_id uuid, gross_cents bigint, net_cents bigint, work_cost_entry_id uuid,
        contract_cost_entry_id uuid, operation_id uuid, reversal_of uuid
      );
      grant select, insert, update, delete on public.ledger_entries to authenticated;
      create table storage.buckets (id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (bucket_id text, name text, unique (bucket_id, name));
      alter table storage.objects enable row level security;
      grant select,insert,update,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$
        select (string_to_array($1, '/'))[1:cardinality(string_to_array($1, '/')) - 1]
      $$;
      create function storage.filename(text) returns text language sql immutable as $$
        select (string_to_array($1, '/'))[cardinality(string_to_array($1, '/'))]
      $$;
      insert into public.tenants values ('${tenant}','Empresa','B99999999'), ('${otherTenant}','Otra','B99999998');
      insert into public.suppliers values ('${supplier}','${tenant}','Distribuidor');
    `)
    for (const migration of [
      '20261125075527_ledger_fiscal_breakdown.sql',
      '20261213143000_supplier_invoices.sql',
    ]) {
      await db.exec(
        await readFile(
          new URL('../../../supabase/migrations/' + migration, import.meta.url),
          'utf8',
        ),
      )
    }
    await asUser(office)
  }, 30000)

  beforeEach(async () => {
    await db.exec(`
      reset role;
      truncate storage.objects, public.supplier_payment_reversals, public.supplier_payment_applications,
        public.supplier_payments, public.supplier_invoice_due_dates, public.supplier_invoices, public.ledger_entries;
    `)
    await asUser(office)
  })

  afterAll(() => db.close())

  async function asUser(user: string) {
    await db.exec('set role authenticated')
    await db.query("select set_config('test.uid', $1, false)", [user])
  }
  async function draft(id: string) {
    return db.query<{ version: number }>(
      'select public.save_supplier_invoice_draft($1,$2,0,$3,false) as version',
      [tenant, id, '{}'],
    )
  }
  async function register(id: string, value: unknown) {
    return db.query<{ id: string }>('select public.register_supplier_invoice($1,$2,1,$3) as id', [
      tenant,
      id,
      JSON.stringify(value),
    ])
  }

  it('registers once, reconciles VAT and terms, and protects the unique ledger entry', async () => {
    expect((await draft(invoice)).rows).toEqual([{ version: 1 }])
    const ledgerBefore = await db.query('select id from ledger_entries')
    expect(ledgerBefore.rows).toHaveLength(0)
    await expect(register(invoice, { ...document, terms: dates.slice(0, 1) })).rejects.toThrow(
      'sumar',
    )
    expect((await db.query('select id from ledger_entries')).rows).toHaveLength(0)
    const registered = await register(invoice, document)
    expect(await register(invoice, document)).toEqual(registered)
    await expect(register(invoice, { ...document, concept: 'Otro' })).rejects.toThrow('cambiado')
    expect((await db.query('select amount_cents, vat_breakdown from ledger_entries')).rows).toEqual(
      [{ amount_cents: 23100, vat_breakdown: document.taxes }],
    )
    await expect(
      db.query('delete from ledger_entries where id = $1', [registered.rows[0]?.id]),
    ).rejects.toThrow('factura recibida')
    await expect(db.query("update ledger_entries set concept = 'Otro'")).rejects.toThrow(
      'factura recibida',
    )
    await draft(uuid(7))
    await expect(
      register(uuid(7), { ...document, number: 'a/2026-1', taxId: 'B-12345678' }),
    ).rejects.toThrow('mismo número')
  })

  it('links a reconciled historical expense without inserting another ledger entry', async () => {
    const existing = uuid(12)
    await db.query(
      `insert into public.ledger_entries
      (id,tenant_id,kind,amount_cents,vat_rate,entry_date,concept,document_number,counterparty_tax_id)
      values ($1,$2,'expense',12100,21,'2026-12-02','Anterior','A/2026-2','B12345678')`,
      [existing, tenant],
    )
    const draftId = uuid(13)
    await draft(draftId)
    const incoming = {
      ...document,
      totalCents: 12100,
      number: 'A/2026-2',
      taxes: document.taxes.slice(0, 1),
      terms: [{ date: '2026-12-20', amountCents: 12100 }],
    }
    await expect(register(draftId, incoming)).rejects.toThrow('apunte existente')
    expect((await register(draftId, { ...incoming, existingEntryId: existing })).rows).toEqual([
      { id: existing },
    ])
    expect(
      (await db.query("select id from ledger_entries where document_number = 'A/2026-2'")).rows,
    ).toEqual([{ id: existing }])
  })

  it('applies one payment to multiple invoices, prevents duplicate spending and restores balances after reversal', async () => {
    await draft(invoice)
    await register(invoice, document)
    await draft(uuid(13))
    await register(uuid(13), { ...document, number: 'A/2026-2' })
    const options = await db.query<{ id: string; invoice_id: string }>(
      'select id, invoice_id from supplier_payment_options($1,$2,$3)',
      [tenant, supplier, invoice],
    )
    const first = options.rows.find((row) => row.invoice_id === invoice)
    const second = options.rows.find((row) => row.invoice_id === uuid(13))
    if (!first || !second) throw new Error('Missing fixture due dates')
    const applications = { [first.id]: 2500, [second.id]: 4000 }
    const record = (operation: string, value: unknown) =>
      db.query("select record_supplier_payment($1,$2,$3,'2026-12-10','transfer',$4)", [
        tenant,
        operation,
        supplier,
        JSON.stringify(value),
      ])
    const payment = uuid(8)
    await record(payment, applications)
    await record(payment, applications)
    await expect(record(payment, { [first.id]: 1 })).rejects.toThrow('reutilizada')
    await expect(record(uuid(9), { [first.id]: 2501 })).rejects.toThrow('supera el saldo')
    expect(
      (await db.query('select pending_cents from supplier_due_balances where id = $1', [first.id]))
        .rows,
    ).toEqual([{ pending_cents: 2500 }])
    const exports = await db.query<{
      supplier_invoice_export: { expenses: unknown[]; applications: unknown[] }
    }>("select supplier_invoice_export($1,'2026-12-01','2027-01-01')", [tenant])
    expect(exports.rows[0]?.supplier_invoice_export.expenses).toHaveLength(0)
    expect(exports.rows[0]?.supplier_invoice_export.applications).toHaveLength(2)
    const reverse = () =>
      db.query("select reverse_supplier_payment($1,$2,$3,'Duplicado')", [tenant, uuid(10), payment])
    await reverse()
    await reverse()
    expect(
      (await db.query('select pending_cents from supplier_due_balances where id = $1', [first.id]))
        .rows,
    ).toEqual([{ pending_cents: 5000 }])
    expect((await db.query('select id from ledger_entries')).rows).toHaveLength(2)
  })

  it('prevents worker reads, writes and Storage access and other-tenant writes', async () => {
    const draftId = uuid(11)
    const path = tenant + '/' + draftId + '/' + 'a'.repeat(64) + '.pdf'
    await draft(draftId)
    await db.query("insert into storage.objects values ('supplier-invoice-originals',$1)", [path])
    await expect(
      db.query("select save_supplier_invoice_draft($1,$2,0,'{}',false)", [otherTenant, uuid(11)]),
    ).rejects.toThrow('Sin permiso')
    await asUser(worker)
    expect((await db.query('select id from supplier_invoice_list')).rows).toHaveLength(0)
    expect(
      (await db.query('select name from storage.objects where name = $1', [path])).rows,
    ).toHaveLength(0)
    await expect(draft(uuid(14))).rejects.toThrow('Sin permiso')
    await expect(
      db.query("insert into storage.objects values ('supplier-invoice-originals',$1)", [path]),
    ).rejects.toThrow('security')
    await asUser(office)
    expect(
      (await db.query('select name from storage.objects where name = $1', [path])).rows,
    ).toHaveLength(1)
  })
})
