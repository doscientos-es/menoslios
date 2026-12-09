import { readFile } from 'node:fs/promises'

import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

describe('automatic installment drafts', () => {
  const db = new PGlite()
  const tenant = 'ab000000-0000-4000-8000-000000000001'
  const client = 'ab000000-0000-4000-8000-000000000002'
  const estimate = 'ab000000-0000-4000-8000-000000000003'
  const first = 'ab000000-0000-4000-8000-000000000004'
  const second = 'ab000000-0000-4000-8000-000000000005'

  beforeAll(async () => {
    await db.exec(`
      create role anon; create role authenticated;
      create schema app_private;
      create table public.estimates (
        id uuid primary key, tenant_id uuid, client_id uuid, title text, status text,
        conversion_destination text, vat_rate numeric, responded_at timestamptz
      );
      create table public.estimate_milestones (
        id uuid primary key, tenant_id uuid, estimate_id uuid, position integer,
        label text, percent numeric
      );
      create table public.invoice_milestone_drafts (
        id uuid primary key default gen_random_uuid(), tenant_id uuid, estimate_id uuid,
        milestone_id uuid, client_id uuid, concept text, total_cents bigint, vat_rate numeric,
        due_date date not null, status text not null default 'draft', issued_invoice_id uuid,
        issue_operation_id uuid, updated_at timestamptz, unique(estimate_id, milestone_id)
      );
      create table public.invoices (
        id uuid primary key default gen_random_uuid(), tenant_id uuid, estimate_id uuid,
        milestone_id uuid, issue_operation_id uuid unique, client_id uuid, concept text,
        total_cents bigint check(total_cents < 9000000), vat_rate numeric, status text,
        issued_at date, due_date date, unique(estimate_id, milestone_id)
      );
      create table public.estimate_publications (estimate_id uuid, tenant_id uuid, snapshot jsonb);
      create function app_private.estimate_agreement_metadata(jsonb) returns jsonb
        language sql as $$select '{}'::jsonb$$;
      create function public.estimate_publication_snapshot(p_estimate_id uuid) returns jsonb
        language sql as $$select jsonb_build_object('estimate', to_jsonb(e) ||
          jsonb_build_object('estimate_milestones', (select jsonb_agg(to_jsonb(m) - 'invoice_on_acceptance')
            from public.estimate_milestones m where m.estimate_id=e.id)))
          from public.estimates e where e.id=p_estimate_id$$;
      create function public.prepare_first_invoice_draft_on_acceptance() returns trigger
        language plpgsql as $$begin return new; end$$;
      create trigger estimates_prepare_first_invoice_draft_after_acceptance
        after update of status on public.estimates for each row
        execute function public.prepare_first_invoice_draft_on_acceptance();
    `)
    await db.exec(
      await readFile(
        new URL(
          '../../supabase/migrations/20261123074454_prepare_installment_invoice_drafts.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
    await db.exec(
      await readFile(
        new URL(
          '../../supabase/migrations/20261207132502_automatic_acceptance_invoices.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    )
  }, 30000)

  afterAll(async () => db.close())

  async function fixture(percent1: number, percent2: number, gross: number, destination = 'work') {
    await db.exec(
      'truncate public.invoice_milestone_drafts, public.estimate_milestones, public.estimate_publications, public.estimates, public.invoices',
    )
    await db.query(
      `insert into public.estimates values ($1, $2, $3, 'Servicio', 'sent', $4, 21, null)`,
      [estimate, tenant, client, destination],
    )
    await db.query(
      `insert into public.estimate_milestones(id,tenant_id,estimate_id,position,label,percent) values
      ($1, $3, $4, 0, 'Primero', $5), ($2, $3, $4, 1, 'Segundo', $6)`,
      [first, second, tenant, estimate, percent1, percent2],
    )
    await db.query(
      `insert into public.estimate_publications values ($1, $2, jsonb_build_object('agreement', jsonb_build_object('price', jsonb_build_object('totalCents', $3::int))))`,
      [estimate, tenant, gross],
    )
  }

  async function accept() {
    return db.query(
      `update public.estimates set status = 'accepted', responded_at = now() where id = $1`,
      [estimate],
    )
  }

  it('prepares all unmarked payments as drafts with exact rounding and no future due date', async () => {
    await fixture(50, 50, 10001)
    await accept()
    const drafts = await db.query<{
      milestone_id: string
      total_cents: number
      due_date: Date | null
    }>(
      `select milestone_id, total_cents, due_date from public.invoice_milestone_drafts order by milestone_id`,
    )
    expect(drafts.rows.map((row) => Number(row.total_cents))).toEqual([5001, 5000])
    expect(drafts.rows[0]?.due_date).toBeNull()
    expect(drafts.rows[1]?.due_date).toBeNull()
    const count = await db.query<{ count: number }>('select count(*) as count from public.invoices')
    expect(Number(count.rows[0]?.count)).toBe(0)
    const retry = await db.query<{ id: string }>(
      'select public.build_invoice_milestone_draft($1, $2, $3) as id',
      [tenant, estimate, second],
    )
    const original = await db.query<{ id: string }>(
      'select id from public.invoice_milestone_drafts where milestone_id = $1',
      [second],
    )
    expect(retry.rows[0]?.id).toBe(original.rows[0]?.id)
  })

  it('prepares every defined payment in incomplete legacy plans without inventing the rest', async () => {
    await fixture(30, 30, 10000)
    await accept()
    const drafts = await db.query<{ total_cents: number }>(
      'select total_cents from public.invoice_milestone_drafts',
    )
    expect(drafts.rows.map((row) => Number(row.total_cents))).toEqual([3000, 3000])
  })

  it('does not create milestone drafts for contracts', async () => {
    await fixture(50, 50, 10000, 'contract')
    await accept()
    const result = await db.query<{ count: number }>(
      'select count(*) as count from public.invoice_milestone_drafts',
    )
    expect(Number(result.rows[0]?.count)).toBe(0)
  })

  it('never prepares drafts whose rounded amounts exceed the agreed total', async () => {
    await fixture(50, 50, 1)
    await db.query(
      `insert into public.estimate_milestones(id,tenant_id,estimate_id,position,label,percent) values
      ('ab000000-0000-4000-8000-000000000006', $1, $2, 2, 'Final', 0)`,
      [tenant, estimate],
    )
    await expect(accept()).rejects.toMatchObject({ code: 'P0409' })
    const result = await db.query<{ count: number }>(
      'select count(*) as count from public.invoice_milestone_drafts',
    )
    expect(Number(result.rows[0]?.count)).toBe(0)
  })
  it('issues a marked acceptance payment and leaves the remaining payment ready in drafts', async () => {
    await fixture(50, 50, 10001)
    await db.query('update public.estimate_milestones set invoice_on_acceptance=true where id=$1', [
      first,
    ])
    await accept()
    const invoices = await db.query<{ due_date: string }>(
      'select milestone_id,total_cents,status,issued_at,due_date from public.invoices',
    )
    expect(invoices.rows).toHaveLength(1)
    expect(invoices.rows[0]).toMatchObject({
      milestone_id: first,
      total_cents: 5001,
      status: 'issued',
    })
    expect(invoices.rows[0]?.due_date).not.toBeNull()
    const drafts = await db.query(
      "select milestone_id,total_cents,due_date from public.invoice_milestone_drafts where status='draft'",
    )
    expect(drafts.rows).toEqual([{ milestone_id: second, total_cents: 5000, due_date: null }])
    const linked = await db.query<{ issued_invoice_id: string; issue_operation_id: string }>(
      'select issued_invoice_id,issue_operation_id from public.invoice_milestone_drafts where milestone_id=$1',
      [first],
    )
    expect(linked.rows[0]?.issued_invoice_id).toBeTruthy()
    expect(linked.rows[0]?.issue_operation_id).toBeTruthy()
    await accept()
    expect((await db.query('select * from public.invoices')).rows).toHaveLength(1)
    expect((await db.query('select * from public.invoice_milestone_drafts')).rows).toHaveLength(2)
  })

  it('does not promote a later payment when the acceptance deposit is zero', async () => {
    await fixture(0, 100, 10000)
    await db.query(
      "update public.estimate_milestones set label='Señal a la aceptación' where id=$1",
      [first],
    )
    await accept()
    expect((await db.query('select * from public.invoices')).rows).toHaveLength(0)
    expect(
      (
        await db.query(
          'select milestone_id,total_cents,due_date from public.invoice_milestone_drafts',
        )
      ).rows,
    ).toEqual([{ milestone_id: second, total_cents: 10000, due_date: null }])
  })

  it('recognizes the legacy factory deposit and lets an explicit false disable automatic issuance', async () => {
    await fixture(100, 0, 10000)
    await db.query(
      "update public.estimate_milestones set label='Señal a la aceptación' where id=$1",
      [first],
    )
    await accept()
    expect((await db.query('select milestone_id,total_cents from public.invoices')).rows).toEqual([
      { milestone_id: first, total_cents: 10000 },
    ])
    expect(
      (await db.query("select * from public.invoice_milestone_drafts where status='draft'")).rows,
    ).toHaveLength(0)
    await fixture(100, 0, 10000)
    await db.query(
      "update public.estimate_milestones set label='Señal a la aceptación',invoice_on_acceptance=false where id=$1",
      [first],
    )
    await accept()
    expect((await db.query('select * from public.invoices')).rows).toHaveLength(0)
    expect(
      (await db.query("select * from public.invoice_milestone_drafts where status='draft'")).rows,
    ).toHaveLength(1)
  })

  it('uses the explicit trigger regardless of payment position and preserves the published trigger', async () => {
    await fixture(50, 50, 10000)
    await db.query('update public.estimate_milestones set invoice_on_acceptance=true where id=$1', [
      second,
    ])
    const publication = await db.query<{
      snapshot: {
        estimate: { estimate_milestones: Array<{ id: string; invoice_on_acceptance: boolean }> }
      }
    }>('select public.estimate_publication_snapshot($1) as snapshot', [estimate])
    expect(publication.rows[0]?.snapshot.estimate.estimate_milestones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: second, invoice_on_acceptance: true }),
      ]),
    )
    await accept()
    expect((await db.query('select milestone_id from public.invoices')).rows).toEqual([
      { milestone_id: second },
    ])
    expect(
      (
        await db.query(
          "select milestone_id from public.invoice_milestone_drafts where status='draft'",
        )
      ).rows,
    ).toEqual([{ milestone_id: first }])
  })

  it('rolls back acceptance and every draft if automatic invoice issuance fails', async () => {
    await fixture(50, 50, 20000000)
    await db.query('update public.estimate_milestones set invoice_on_acceptance=true where id=$1', [
      second,
    ])
    await expect(accept()).rejects.toMatchObject({ code: '23514' })
    expect((await db.query('select status,responded_at from public.estimates')).rows).toEqual([
      { status: 'sent', responded_at: null },
    ])
    expect((await db.query('select * from public.invoices')).rows).toHaveLength(0)
    expect((await db.query('select * from public.invoice_milestone_drafts')).rows).toHaveLength(0)
  })

  it('keeps internal issuance and publication helpers inaccessible to API roles', async () => {
    for (const role of ['anon', 'authenticated']) {
      const privileges = await db.query(
        "select has_function_privilege($1,'public.prepare_first_invoice_draft_on_acceptance()','execute') as trigger, has_function_privilege($1,'public.estimate_publication_snapshot(uuid)','execute') as publication",
        [role],
      )
      expect(privileges.rows).toEqual([{ trigger: false, publication: false }])
    }
  })
  it('rejects legacy payment plans above 100 percent instead of preparing excess invoices', async () => {
    await fixture(70, 50, 10000)
    await expect(accept()).rejects.toMatchObject({ code: 'P0409' })
    expect((await db.query('select * from public.invoice_milestone_drafts')).rows).toHaveLength(0)
    expect((await db.query('select * from public.invoices')).rows).toHaveLength(0)
  })
})
