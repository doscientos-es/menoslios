import { readFileSync } from 'node:fs'

import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261209162439_project_history.sql', 'utf8')
const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
const [tenant, otherTenant, estimate, otherEstimate, draft] = [id(1), id(2), id(3), id(4), id(5)]
const [work, contract, visit, invoice, ledger] = [id(6), id(7), id(8), id(9), id(10)]
const [owner, editor, stranger] = [id(11), id(12), id(13)]

it('combines project events, keeps replaced records, and applies actor and tenant permissions', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create role service_role;
      create schema auth;
      create schema app_private;
      create type public.app_role as enum ('owner', 'admin', 'editor', 'viewer');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.actor', true), '')::uuid
      $$;
      create table memberships (tenant_id uuid, actor_id uuid, role public.app_role);
      insert into memberships values
        ('${tenant}', '${owner}', 'owner'),
        ('${tenant}', '${editor}', 'editor'),
        ('${otherTenant}', '${stranger}', 'owner');
      create function public.has_role(target uuid, allowed public.app_role[]) returns boolean
      language sql stable security definer set search_path = '' as $$
        select exists(select 1 from public.memberships
          where tenant_id=target and actor_id=auth.uid() and role=any(allowed))
      $$;
      create function public.tenant_can_write(uuid) returns boolean language sql stable as $$
        select $1 = '${tenant}'::uuid
      $$;
      create table estimates (id uuid, tenant_id uuid, number text, status text,
        created_at timestamptz not null default now(), responded_at timestamptz, responded_by text,
        viewed_at timestamptz, email_sent_at timestamptz, followup_sent_at timestamptz,
        reminder_sent_at timestamptz, primary key (id, tenant_id));
      create view accepted_project_overview with (security_invoker = true) as
        select id as estimate_id, tenant_id from estimates where status='accepted'
          and public.has_role(tenant_id, array['owner','admin','editor']::public.app_role[]);
      create table work_orders (id uuid, tenant_id uuid, origin_estimate_id uuid);
      create table service_contracts (id uuid, tenant_id uuid, origin_estimate_id uuid);
      create table service_visits (id uuid, tenant_id uuid, title text, work_order_id uuid, contract_id uuid);
      create table service_visit_report_versions (id uuid, tenant_id uuid, visit_id uuid);
      create table work_order_extras (id uuid, tenant_id uuid, work_order_id uuid,
        description text, proposed_at timestamptz, proposed_by uuid);
      create table contract_billing_periods (id uuid, tenant_id uuid, contract_id uuid);
      create table invoices (id uuid, tenant_id uuid, number text, created_at timestamptz,
        estimate_id uuid, work_extra_id uuid, contract_period_id uuid, last_reminder_at timestamptz);
      create table estimate_manual_acceptances (tenant_id uuid, estimate_id uuid,
        accepted_at timestamptz, accepted_by text, recorded_by uuid);
      create table estimate_change_requests (id uuid, tenant_id uuid, estimate_id uuid, created_at timestamptz,
        requester_name text, message text, reviewed_at timestamptz, reviewed_by uuid);
      create table work_order_events (id uuid, tenant_id uuid, work_order_id uuid,
        occurred_at timestamptz, kind text, payload jsonb, actor_id uuid);
      create table service_contract_events (id uuid, tenant_id uuid, contract_id uuid,
        occurred_at timestamptz, kind text, payload jsonb, actor_id uuid);
      create table service_visit_events (id uuid, tenant_id uuid, visit_id uuid,
        occurred_at timestamptz, kind text, payload jsonb, actor_id uuid);
      create table visit_appointment_links (id uuid, tenant_id uuid, visit_id uuid,
        responded_at timestamptz, response text, token_hash text);
      create table project_work_report_writes (operation_id uuid, tenant_id uuid, estimate_id uuid,
        report_id uuid, created_at timestamptz, revision integer, actor_id uuid);
      create table project_work_reports (id uuid, tenant_id uuid, estimate_id uuid, status text,
        revision integer, report_date date);
      create table service_visit_report_email_deliveries (id uuid, tenant_id uuid,
        report_version_id uuid, sent_at timestamptz, recipient_email text, provider_message_id text,
        token_ciphertext text);
      create table service_visit_report_email_provider_events (event_id text, provider_message_id text,
        recipient_email text, event_type text, occurred_at timestamptz);
      create table work_extra_decisions (id uuid, tenant_id uuid, extra_id uuid, decided_at timestamptz,
        decision text, customer_name text, decided_by uuid);
      create table invoice_milestone_drafts (id uuid, tenant_id uuid, estimate_id uuid, created_at timestamptz,
        concept text, total_cents bigint, vat_rate numeric, due_date date, status text);
      create table invoice_work_extra_drafts (like invoice_milestone_drafts, work_order_id uuid);
      create table invoice_contract_period_drafts (like invoice_milestone_drafts, contract_id uuid);
      create table invoice_delivery_events (id uuid, tenant_id uuid, invoice_id uuid,
        happened_at timestamptz, recipient_email text);
      create table invoice_payment_operations (id uuid, tenant_id uuid, invoice_id uuid, created_at timestamptz);
      create table invoice_payment_refunds (like invoice_payment_operations);
      create table work_cost_entries (id uuid, tenant_id uuid, work_order_id uuid, created_at timestamptz,
        reversal_of uuid, description text, created_by uuid);
      create table contract_cost_entries (like work_cost_entries, contract_id uuid);
      create table ledger_expense_allocations (id uuid, tenant_id uuid, ledger_entry_id uuid,
        work_order_id uuid, contract_id uuid, created_at timestamptz, reversal_of uuid);
      create table ledger_entries (id uuid, tenant_id uuid, estimate_id uuid, kind text, concept text,
        created_at timestamptz, entry_date date, category text, amount_cents bigint, vat_rate numeric,
        vat_breakdown jsonb);
      grant usage on schema auth to authenticated;
      grant select on all tables in schema public to authenticated;
      revoke select on visit_appointment_links, service_visit_report_email_deliveries from authenticated;
      grant select (id, tenant_id, visit_id, responded_at, response) on visit_appointment_links to authenticated;
      grant select (id, tenant_id, report_version_id, sent_at, recipient_email, provider_message_id)
        on service_visit_report_email_deliveries to authenticated;
      grant update (last_reminder_at) on invoices to service_role;
      grant select (last_reminder_at) on invoices to service_role;
      grant update (email_sent_at) on estimates to service_role;
      grant select (email_sent_at) on estimates to service_role;
      alter table ledger_entries enable row level security;
      create policy private_expense on ledger_entries for select to authenticated
        using (public.has_role(tenant_id, array['owner','admin']::public.app_role[]));
      insert into estimates (id, tenant_id, number, status, created_at, responded_at, email_sent_at) values
        ('${estimate}', '${tenant}', 'P-1', 'accepted', '2026-01-01', '2026-01-08', '2026-01-06'),
        ('${otherEstimate}', '${otherTenant}', 'P-2', 'accepted', '2026-01-05', null, null),
        ('${draft}', '${tenant}', 'P-3', 'draft', '2026-01-05', null, null);
      insert into work_orders values ('${work}', '${tenant}', '${estimate}');
      insert into service_contracts values ('${contract}', '${tenant}', '${estimate}');
      insert into service_visits values ('${visit}', '${tenant}', 'Revisión', '${work}', '${contract}');
      insert into service_visit_events values
        ('${id(20)}', '${tenant}', '${visit}', '2026-01-10', 'schedule_changed',
         '{"from":{"start":"2026-02-01T10:00:00+00:00"},"to":{"start":"2026-02-03T11:00:00+00:00"}}', '${owner}');
      insert into invoices values
        ('${invoice}', '${tenant}', 'F-1', '2026-01-15', '${estimate}', null, null, '2026-02-05');
      insert into invoice_delivery_events values ('${id(21)}', '${tenant}', '${invoice}', '2026-01-16', 'cliente@example.test');
      insert into ledger_entries (id, tenant_id, estimate_id, kind, concept, created_at, amount_cents)
        values ('${ledger}', '${tenant}', '${estimate}', 'expense', 'Material', '2026-01-18', 1200);
      insert into invoice_work_extra_drafts (id, tenant_id, work_order_id, created_at, concept, total_cents, status)
        values ('${id(25)}', '${tenant}', '${work}', '2026-01-12', 'Extra', 1500, 'draft');
    `)
    await db.exec(migration)
    await db.exec(`
      set role service_role;
      update invoices set last_reminder_at='2026-02-10';
      update estimates set email_sent_at='2026-01-07' where email_sent_at is not null;
      reset role;
      set test.actor='${owner}';
      update ledger_entries set amount_cents=1400;
      delete from ledger_entries;
      update invoice_work_extra_drafts set due_date='2026-03-01';
      set role authenticated;
    `)
    const insertContact = (project: string, operation: string, company = tenant) =>
      db.query(
        `insert into project_history_entries (id, tenant_id, estimate_id, channel, detail, occurred_at)
         values ($1,$2,$3,'whatsapp','Fecha acordada con el cliente','2026-01-15')
         on conflict(id) do nothing`,
        [operation, company, project],
      )

    await insertContact(estimate, id(22))
    await insertContact(estimate, id(22))
    await expect(insertContact(draft, id(23))).rejects.toThrow('row-level security')
    await expect(insertContact(otherEstimate, id(23), otherTenant)).rejects.toThrow(
      'row-level security',
    )
    await expect(db.exec("update project_history_entries set detail = 'Alterado'")).rejects.toThrow(
      'permission denied',
    )
    await expect(
      db.exec(`insert into project_history_entries (tenant_id, estimate_id, kind)
        values ('${tenant}', '${estimate}', 'estimate.email')`),
    ).rejects.toThrow('permission denied')

    type Event = {
      event_id: string
      occurred_at: Date
      kind: string
      actor_id: string | null
      detail: string | null
      channel: string | null
      invoice_id: string | null
      previous_state: string | null
      next_state: string | null
    }
    const list = (category: string | null = null) =>
      db.query<Event>('select * from public.list_project_history($1,$2,$3)', [
        tenant,
        estimate,
        category,
      ])

    const { rows } = await list()
    expect(rows.map((row) => row.kind)).toEqual(
      expect.arrayContaining([
        'expense.added',
        'expense.changed',
        'expense.removed',
        'invoice.draft_updated',
        'invoice.email',
        'estimate.accepted',
      ]),
    )
    expect(rows.filter((row) => row.kind === 'visit.schedule_changed')).toMatchObject([
      {
        previous_state: '2026-02-01T10:00:00+00:00',
        next_state: '2026-02-03T11:00:00+00:00',
      },
    ])
    const contacts = (await list('communication')).rows
    expect(contacts.filter((row) => row.kind === 'contact')).toMatchObject([
      { actor_id: owner, channel: 'whatsapp', detail: 'Fecha acordada con el cliente' },
    ])
    expect(contacts.filter((row) => row.kind === 'estimate.email')).toHaveLength(2)
    expect(contacts.filter((row) => row.kind === 'invoice.reminder')).toMatchObject([
      { invoice_id: invoice },
      { invoice_id: invoice },
    ])

    for (let index = 30; index < 54; index++) await insertContact(estimate, id(index))
    const page = (await list('communication')).rows
    expect(page).toHaveLength(21)
    const cursor = page[19]
    if (!cursor) throw new Error('Falta el cursor de la primera página.')
    const next = await db.query<Event>(
      'select * from public.list_project_history($1,$2,$3,$4,$5)',
      [tenant, estimate, 'communication', cursor.occurred_at, cursor.event_id],
    )
    expect(next.rows[0]?.event_id).toBe(page[20]?.event_id)
    expect(new Set([...page.slice(0, 20), ...next.rows].map(({ event_id }) => event_id)).size).toBe(
      contacts.length + 24,
    )
    await db.exec(`set test.actor='${editor}'`)
    expect((await list('change')).rows.some((row) => row.kind.startsWith('expense.'))).toBe(false)
    await db.exec(`set test.actor='${stranger}'`)
    expect((await list()).rows).toEqual([])
    await db.exec('set role anon')
    await expect(list()).rejects.toThrow('permission denied')
  } finally {
    await db.close()
  }
})
