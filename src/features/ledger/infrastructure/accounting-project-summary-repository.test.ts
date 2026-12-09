import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import type { AccountingProject } from '../domain/accounting-project'
import { loadProjectSummary } from './accounting-project-summary-repository'

const project: AccountingProject = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Proyecto',
  number: 'P-1',
  clientName: 'Cliente',
  targets: [{ id: 'work', kind: 'work', status: 'in_progress' }],
}
const summary = {
  billedNetCents: 10000,
  collectedGrossCents: 6050,
  actualCostCents: 4000,
  activeCostCount: 1,
  invoiceCount: 1,
  costsReviewed: true,
}

function fixtureDb(entries: unknown[] = [], allocations: unknown[] = []) {
  const rpc = vi.fn(async (_name: string, _args: unknown) => ({
    data: summary,
    error: null as { message: string } | null,
  }))
  const filters = vi.fn()
  const from = vi.fn((table: string) => {
    const query = {
      select: () => query,
      eq: (key: string, value: string) => {
        filters(key, value)
        return query
      },
      in: () => query,
      order: () => query,
      range: (start: number) =>
        Promise.resolve({
          data:
            start !== 0
              ? []
              : table === 'ledger_entries'
                ? entries
                : table === 'ledger_expense_allocations'
                  ? allocations
                  : [{ total_cents: 12100, vat_rate: 21, paid_cents: 6050 }],
          error: null,
        }),
    }
    return query
  })
  return { db: { rpc, from } as unknown as SupabaseClient, rpc, from, filters }
}

describe('project summary reads', () => {
  it('uses the existing aggregate RPC without loading full financial histories for the list', async () => {
    const { db, rpc, from } = fixtureDb()
    expect(await loadProjectSummary('tenant', project, db)).toMatchObject({
      billedCents: 10000,
      costCents: 4000,
      marginCents: 6000,
      collectedCents: 6050,
    })
    expect(rpc).toHaveBeenCalledWith('work_profitability_summary', {
      p_tenant_id: 'tenant',
      p_work_order_id: 'work',
    })
    expect(from.mock.calls).toEqual([['ledger_entries']])
  })
  it('shows the provisional margin of an invoiced estimate awaiting conversion', async () => {
    const { db, rpc, filters } = fixtureDb()
    expect(await loadProjectSummary('tenant', { ...project, targets: [] }, db)).toMatchObject({
      billedCents: 10000,
      collectedCents: 6050,
      costCents: null,
      marginCents: 10000,
      marginPercent: 100,
      marginIsProvisional: true,
      costsReviewed: false,
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(filters).toHaveBeenCalledWith('tenant_id', 'tenant')
    expect(filters).toHaveBeenCalledWith('estimate_id', project.id)
  })
  it('shows an existing project expense without IVA even without a work or contract', async () => {
    const { db } = fixtureDb([
      {
        id: 'expense',
        amount_cents: 242000,
        vat_rate: 21,
      },
    ])
    const result = await loadProjectSummary('tenant', { ...project, targets: [] }, db)
    expect(result).toMatchObject({
      costCents: 200000,
      marginCents: -190000,
      marginIsProvisional: true,
    })
  })
  it('does not count the allocated portion twice and ignores reversed allocations', async () => {
    const { db, rpc } = fixtureDb(
      [{ id: 'expense', amount_cents: 242000, vat_rate: 21 }],
      [
        { id: 'allocation', ledger_entry_id: 'expense', reversal_of: null, net_cents: 50000 },
        { id: 'old', ledger_entry_id: 'expense', reversal_of: null, net_cents: 30000 },
        { id: 'reverse', ledger_entry_id: 'expense', reversal_of: 'old', net_cents: -30000 },
      ],
    )
    rpc.mockResolvedValueOnce({
      data: { ...summary, actualCostCents: 50000 },
      error: null,
    })
    expect(await loadProjectSummary('tenant', project, db)).toMatchObject({ costCents: 200000 })
  })
  it('counts shared estimate invoices once when a project has several operational targets', async () => {
    const { db, rpc } = fixtureDb()
    rpc.mockResolvedValueOnce({
      data: { ...summary, billedNetCents: 20000, collectedGrossCents: 12100, invoiceCount: 2 },
      error: null,
    })
    rpc.mockResolvedValueOnce({
      data: {
        ...summary,
        billedNetCents: 30000,
        collectedGrossCents: 18150,
        actualCostCents: 5000,
        invoiceCount: 2,
      },
      error: null,
    })
    const result = await loadProjectSummary(
      'tenant',
      {
        ...project,
        targets: [...project.targets, { id: 'contract', kind: 'contract', status: 'active' }],
      },
      db,
    )
    expect(result).toMatchObject({
      billedCents: 40000,
      collectedCents: 24200,
      costCents: 9000,
      marginCents: 31000,
      marginIsProvisional: true,
    })
    expect(rpc).toHaveBeenCalledWith('contract_profitability_summary', {
      p_tenant_id: 'tenant',
      p_contract_id: 'contract',
    })
  })
  it('propagates permission errors and shows a provisional margin during work review', async () => {
    const { db, rpc } = fixtureDb()
    rpc.mockResolvedValueOnce({ data: summary, error: { message: 'permission denied' } })
    await expect(loadProjectSummary('tenant', project, db)).rejects.toThrow('permission denied')
    rpc.mockResolvedValueOnce({ data: { ...summary, costsReviewed: false }, error: null })
    expect(await loadProjectSummary('tenant', project, db)).toMatchObject({
      marginCents: summary.billedNetCents - summary.actualCostCents,
      marginIsProvisional: true,
    })
  })
})
