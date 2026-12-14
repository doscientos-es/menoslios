import { describe, expect, it } from 'vitest'

import type { Estimate, EstimateLine, LedgerEntry } from '../domain/types'
import {
  estimateFromRow,
  ledgerFromRow,
  ledgerToRow,
  lineToRow,
  milestoneToRow,
} from './supabase-mappers'

const estimate = { id: 'estimate-1', tenantId: 'tenant-1' } as Estimate
const line: EstimateLine = {
  id: 'line-1',
  catalogItemId: 'catalog-item-1',
  description: 'Pintura de paredes',
  details: 'Acabado mate',
  kind: 'material',
  unit: 'm²',
  quantity: 10,
  unitPriceCents: 500,
  discountPercent: 0,
}

describe('estimate line details persistence', () => {
  it('maps optional details to and from estimate line rows', () => {
    const row = lineToRow(estimate, line, 0)

    expect(row).toMatchObject({ details: 'Acabado mate', catalog_item_id: 'catalog-item-1' })
    expect(
      estimateFromRow({
        id: 'estimate-1',
        tenant_id: 'tenant-1',
        estimate_lines: [{ ...row, id: line.id, estimate_id: 'estimate-1' }],
        estimate_milestones: [],
      }).lines[0],
    ).toMatchObject({ details: 'Acabado mate', catalogItemId: 'catalog-item-1' })
  })

  it('stores an empty optional description as null', () => {
    expect(lineToRow(estimate, { ...line, details: '  ' }, 0).details).toBeNull()
  })
})

it('round trips explicit acceptance triggers and preserves missing legacy flags', () => {
  for (const flag of [true, false, undefined]) {
    const milestone = {
      id: 'm',
      label: 'Al finalizar',
      percent: 100,
      ...(flag === undefined ? {} : { invoiceOnAcceptance: flag }),
    }
    const row = milestoneToRow(estimate, milestone, 0)
    expect(row.invoice_on_acceptance).toBe(flag ?? null)
    const mapped = estimateFromRow({
      id: estimate.id,
      estimate_lines: [],
      estimate_milestones: [{ ...row, id: 'm', estimate_id: estimate.id }],
    })
    expect(mapped.milestones[0]).toMatchObject(milestone)
    expect(mapped.milestones[0]?.invoiceOnAcceptance).toBe(flag)
  }
})

it('keeps the legacy factory acceptance trigger when its label is renamed', () => {
  const mapped = estimateFromRow({
    id: estimate.id,
    estimate_lines: [],
    estimate_milestones: [
      {
        id: 'm',
        estimate_id: estimate.id,
        label: 'Señal a la aceptación',
        percent: 50,
        invoice_on_acceptance: null,
      },
    ],
  })
  const milestone = mapped.milestones[0]
  expect(milestone?.invoiceOnAcceptance).toBe(true)
  if (!milestone) throw new Error('Missing fixture milestone')
  expect(milestoneToRow(mapped, { ...milestone, label: 'Anticipo' }, 0).invoice_on_acceptance).toBe(
    true,
  )
})

it('persists expense payment dates separately and explicitly clears them', () => {
  const expense: LedgerEntry = {
    id: 'expense-1',
    tenantId: 'tenant-1',
    kind: 'expense',
    date: '2026-12-01',
    paidOn: '2026-12-03',
    concept: 'Factura',
    category: 'Materiales',
    amountCents: 1210,
    vatRate: 21,
    estimateId: null,
    milestoneId: null,
  }
  const row = ledgerToRow(expense)
  expect(row).toMatchObject({ entry_date: '2026-12-01', paid_on: '2026-12-03' })
  expect(ledgerFromRow(row)).toEqual(expense)
  const cleared = ledgerToRow({ ...expense, paidOn: null })
  expect(cleared.paid_on).toBeNull()
  expect(ledgerFromRow(cleared)).not.toHaveProperty('paidOn')
})
