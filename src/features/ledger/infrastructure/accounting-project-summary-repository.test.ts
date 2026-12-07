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

function fixtureDb() {
  const rpc = vi.fn(async (_name: string, _args: unknown) => ({
    data: summary,
    error: null as { message: string } | null,
  }))
  const filters = vi.fn()
  const query = {
    select: () => query,
    eq: (key: string, value: string) => {
      filters(key, value)
      return query
    },
    order: () => query,
    range: (start: number) =>
      Promise.resolve({
        data: start === 0 ? [{ total_cents: 12100, vat_rate: 21, paid_cents: 6050 }] : [],
        error: null,
      }),
  }
  const from = vi.fn(() => query)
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
    expect(from).not.toHaveBeenCalled()
  })
  it('reads accepted estimates awaiting conversion without inventing costs or margin', async () => {
    const { db, rpc, filters } = fixtureDb()
    expect(await loadProjectSummary('tenant', { ...project, targets: [] }, db)).toMatchObject({
      billedCents: 10000,
      collectedCents: 6050,
      costCents: null,
      marginCents: null,
      costsReviewed: false,
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(filters).toHaveBeenCalledWith('tenant_id', 'tenant')
    expect(filters).toHaveBeenCalledWith('estimate_id', project.id)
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
      hasContracts: true,
    })
    expect(rpc).toHaveBeenCalledWith('contract_profitability_summary', {
      p_tenant_id: 'tenant',
      p_contract_id: 'contract',
    })
  })
  it('propagates permission errors and withholds margin if the work review is pending', async () => {
    const { db, rpc } = fixtureDb()
    rpc.mockResolvedValueOnce({ data: summary, error: { message: 'permission denied' } })
    await expect(loadProjectSummary('tenant', project, db)).rejects.toThrow('permission denied')
    rpc.mockResolvedValueOnce({ data: { ...summary, costsReviewed: false }, error: null })
    expect((await loadProjectSummary('tenant', project, db)).marginCents).toBeNull()
  })
})
