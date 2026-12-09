import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import { projectProfitability, type AccountingProject } from '../domain/accounting-project'
import { listAccountingProjects, loadProjectFinancials } from './accounting-project-repository'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = uuid(1)
const project: AccountingProject = {
  id: uuid(2),
  title: 'Proyecto',
  number: 'P-1',
  clientName: 'Cliente',
  targets: [
    { id: uuid(3), kind: 'work', status: 'in_progress' },
    { id: uuid(4), kind: 'contract', status: 'active' },
  ],
}
type Row = Record<string, unknown>

function fixtureDb(
  tables: Record<string, Row[]>,
  options: { denied?: boolean; reviewed?: boolean; cap?: number } = {},
) {
  const reads: { table: string; filters: [string, unknown][] }[] = []
  const from = (table: string) => {
    const filters: [string, unknown][] = []
    const predicates: ((row: Row) => boolean)[] = []
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => {
        filters.push([key, value])
        predicates.push((row) => row[key] === value)
        return query
      },
      in: (key: string, values: unknown[]) => {
        filters.push([key, values])
        predicates.push((row) => values.includes(row[key]))
        return query
      },
      not: (key: string) => {
        predicates.push((row) => row[key] != null)
        return query
      },
      order: () => query,
      range: async (start: number, end: number) => {
        reads.push({ table, filters })
        return {
          data: (tables[table] ?? [])
            .filter((row) => predicates.every((test) => test(row)))
            .sort((a, b) => String(a.id).localeCompare(String(b.id)))
            .slice(start, Math.min(end + 1, start + (options.cap ?? 500))),
          error: options.denied ? { message: 'permission denied' } : null,
        }
      },
    }
    return query
  }
  const rpc = vi.fn(async () => ({
    data: { costsReviewed: options.reviewed ?? true },
    error: options.denied ? { message: 'permission denied' } : null,
  }))
  return { db: { from, rpc } as unknown as SupabaseClient, reads, rpc }
}

describe('accounting project reads', () => {
  it('loads all accepted projects before filtering/pagination, scopes each source to the tenant and preserves pending conversions', async () => {
    const accepted = Array.from({ length: 7 }, (_, index) => ({
      id: uuid(20 + index),
      title: `Project ${index}`,
      number: `P-${index}`,
      client_id: uuid(8),
      tenant_id: tenant,
      status: 'accepted',
    }))
    const { db, reads } = fixtureDb(
      {
        estimates: [
          ...accepted,
          { ...accepted[0], id: uuid(60), tenant_id: uuid(90) },
          { ...accepted[0], id: uuid(61), status: 'sent' },
        ],
        work_orders: [
          {
            id: uuid(70),
            tenant_id: tenant,
            origin_estimate_id: uuid(20),
            status: 'completed',
          },
        ],
        clients: [{ id: uuid(8), name: 'Cliente', tenant_id: tenant }],
      },
      { cap: 3 },
    )
    const result = await listAccountingProjects(tenant, db)
    expect(result).toHaveLength(7)
    expect(result[0]?.targets[0]?.status).toBe('completed')
    expect(result[1]?.targets).toEqual([])
    expect(result[0]?.clientName).toBe('Cliente')
    expect(
      reads.every((read) =>
        read.filters.some(([key, value]) => key === 'tenant_id' && value === tenant),
      ),
    ).toBe(true)
  })

  it('deduplicates invoices across origins and linked expenses; includes reversals, extra invoices and contract periods correctly', async () => {
    const invoice = {
      id: uuid(10),
      tenant_id: tenant,
      number: 'F-1',
      concept: 'Servicio',
      issued_at: '2026-12-01',
      total_cents: 12100,
      vat_rate: 21,
      paid_cents: 6050,
      estimate_id: project.id,
      work_extra_id: uuid(40),
    }
    const cost = {
      id: uuid(20),
      tenant_id: tenant,
      work_order_id: uuid(3),
      reversal_of: null,
      description: 'Material',
      incurred_on: '2026-12-01',
      signed_total_cost_cents: 4000,
    }
    const allocation = {
      id: uuid(30),
      tenant_id: tenant,
      work_order_id: uuid(3),
      contract_id: null,
      reversal_of: null,
      ledger_entry_id: uuid(50),
      net_cents: 4000,
      work_cost_entry_id: cost.id,
      contract_cost_entry_id: null,
    }
    const { db, reads } = fixtureDb(
      {
        invoices: [
          invoice,
          {
            ...invoice,
            id: uuid(11),
            estimate_id: null,
            work_extra_id: null,
            contract_period_id: uuid(41),
          },
          { ...invoice, id: uuid(12), tenant_id: uuid(90) },
        ],
        work_order_extras: [{ id: uuid(40), tenant_id: tenant, work_order_id: uuid(3) }],
        contract_billing_periods: [{ id: uuid(41), tenant_id: tenant, contract_id: uuid(4) }],
        work_cost_entries: [
          cost,
          { ...cost, id: uuid(21), signed_total_cost_cents: 800 },
          { ...cost, id: uuid(22), reversal_of: uuid(21), signed_total_cost_cents: -800 },
        ],
        ledger_expense_allocations: [
          allocation,
          { ...allocation, id: uuid(31), work_cost_entry_id: uuid(21), net_cents: 800 },
          { ...allocation, id: uuid(32), work_cost_entry_id: null, net_cents: 500 },
          {
            ...allocation,
            id: uuid(33),
            work_cost_entry_id: null,
            net_cents: 500,
            reversal_of: uuid(32),
          },
        ],
        ledger_entries: [
          { id: uuid(50), tenant_id: tenant, concept: 'Ticket', entry_date: '2026-12-02' },
        ],
      },
      { cap: 1 },
    )
    const result = await loadProjectFinancials(tenant, project, db)
    expect(result.incomes).toHaveLength(2)
    expect(result.expenses.map((expense) => expense.netCents).sort((a, b) => a - b)).toEqual([
      800, 4000,
    ])
    expect(projectProfitability(result)).toMatchObject({
      billedCents: 20000,
      collectedCents: 12100,
      costCents: 4800,
      marginCents: 15200,
    })
    expect(
      reads.every((read) =>
        read.filters.some(([key, value]) => key === 'tenant_id' && value === tenant),
      ),
    ).toBe(true)
  })

  it('shows one ledger line for a direct expense with several partial allocations', async () => {
    const entryId = uuid(50)
    const allocation = {
      tenant_id: tenant,
      ledger_entry_id: entryId,
      reversal_of: null,
      work_cost_entry_id: null,
      contract_cost_entry_id: null,
      net_cents: 2_500,
    }
    const { db } = fixtureDb({
      ledger_entries: [
        {
          id: entryId,
          tenant_id: tenant,
          estimate_id: project.id,
          kind: 'expense',
          concept: 'Pintura',
          entry_date: '2026-12-01',
          amount_cents: 12_100,
          vat_rate: 21,
        },
      ],
      ledger_expense_allocations: [
        { ...allocation, id: uuid(31), work_order_id: uuid(3) },
        { ...allocation, id: uuid(32), contract_id: uuid(4) },
        { ...allocation, id: uuid(33), work_order_id: uuid(99) },
      ],
    })
    const result = await loadProjectFinancials(tenant, project, db)
    expect(result.expenses).toHaveLength(1)
    expect(result.expenses[0]).toMatchObject({
      id: entryId,
      netCents: 7_500,
      ledgerEntry: { amountCents: 12_100 },
    })
  })

  it('propagates denied reads instead of presenting zero income or costs', async () => {
    const { db } = fixtureDb({}, { denied: true })
    await expect(listAccountingProjects(tenant, db)).rejects.toThrow('permission denied')
    await expect(loadProjectFinancials(tenant, project, db)).rejects.toThrow('permission denied')
  })
  it('rejects invalid financial data at the repository boundary', async () => {
    const { db } = fixtureDb({
      invoices: [
        { id: uuid(10), tenant_id: tenant, estimate_id: project.id, total_cents: 'invalid' },
      ],
    })
    await expect(loadProjectFinancials(tenant, { ...project, targets: [] }, db)).rejects.toThrow()
  })
})
