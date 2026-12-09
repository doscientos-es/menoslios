import { describe, expect, it } from 'vitest'

import {
  activeProjectEvents,
  projectIsActive,
  projectProfitability,
  type ProjectFinancials,
} from './accounting-project'

const income = {
  id: 'invoice',
  number: 'F-1',
  concept: 'Servicio',
  date: '2026-12-01',
  netCents: 10000,
  grossCents: 12100,
  collectedCents: 6050,
}
const expense = {
  id: 'cost',
  concept: 'Material',
  date: '2026-12-01',
  netCents: 4000,
  source: 'Coste registrado' as const,
}
const financials: ProjectFinancials = {
  incomes: [income],
  expenses: [expense],
  costsReviewed: true,
  hasContracts: false,
}

describe('project profitability', () => {
  it('compares net invoicing to net costs and keeps gross cash separate', () => {
    expect(projectProfitability(financials)).toEqual({
      billedCents: 10000,
      collectedCents: 6050,
      costCents: 4000,
      marginCents: 6000,
      marginPercent: 60,
      marginIsProvisional: false,
      hasInvoices: true,
      costsReviewed: true,
    })
  })
  it('shows a provisional margin while work costs are pending review', () => {
    expect(projectProfitability({ ...financials, costsReviewed: false })).toMatchObject({
      marginCents: 6000,
      marginPercent: 60,
      marginIsProvisional: true,
    })
  })
  it('distinguishes unknown costs from an explicitly reviewed zero-cost job', () => {
    expect(
      projectProfitability({ ...financials, expenses: [], costsReviewed: false }),
    ).toMatchObject({
      costCents: null,
      marginCents: 10000,
      marginPercent: 100,
      marginIsProvisional: true,
    })
    expect(projectProfitability({ ...financials, expenses: [] })).toMatchObject({
      costCents: 0,
      marginCents: 10000,
      marginIsProvisional: false,
    })
    expect(projectProfitability({ ...financials, expenses: [], hasContracts: true })).toMatchObject(
      {
        costCents: null,
        marginCents: 10000,
        marginIsProvisional: true,
      },
    )
  })
  it('shows losses and avoids a percentage when invoiced revenue is zero', () => {
    expect(
      projectProfitability({
        ...financials,
        expenses: [
          {
            ...expense,
            netCents: 12000,
          },
        ],
      }).marginCents,
    ).toBe(-2000)
    expect(projectProfitability({ ...financials, incomes: [] })).toMatchObject({
      marginCents: -4000,
      marginPercent: null,
      marginIsProvisional: true,
      hasInvoices: false,
    })
    expect(
      projectProfitability({ ...financials, incomes: [], expenses: [], costsReviewed: false }),
    ).toMatchObject({
      costCents: null,
      marginCents: 0,
      marginPercent: null,
      marginIsProvisional: true,
    })
    expect(
      projectProfitability({
        ...financials,
        incomes: [
          {
            ...income,
            netCents: 0,
          },
        ],
      }).marginPercent,
    ).toBeNull()
  })
  it('removes reversed costs and allocations even when their events are on different pages', () => {
    expect(
      activeProjectEvents([
        { id: 'old', reversal_of: null },
        { id: 'keep', reversal_of: null },
        { id: 'reverse', reversal_of: 'old' },
      ]),
    ).toEqual([{ id: 'keep', reversal_of: null }])
  })
  it('includes accepted estimates awaiting conversion, active jobs and active contracts', () => {
    const base = { id: 'project', number: 'P-1', title: 'Proyecto', clientName: 'Cliente' }
    expect(projectIsActive({ ...base, targets: [] })).toBe(true)
    expect(
      projectIsActive({ ...base, targets: [{ id: 'work', kind: 'work', status: 'in_progress' }] }),
    ).toBe(true)
    expect(
      projectIsActive({ ...base, targets: [{ id: 'work', kind: 'work', status: 'completed' }] }),
    ).toBe(false)
    expect(
      projectIsActive({
        ...base,
        targets: [{ id: 'contract', kind: 'contract', status: 'active' }],
      }),
    ).toBe(true)
    expect(
      projectIsActive({
        ...base,
        targets: [{ id: 'contract', kind: 'contract', status: 'paused' }],
      }),
    ).toBe(false)
  })
})
