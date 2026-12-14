import { describe, expect, it } from 'vitest'

import type { Estimate, LedgerEntry } from '@/shared/domain/types'

import { acceptedPendingInvoicing, latestEstimates } from './receivables'

function estimate(id: string, patch: Partial<Estimate> = {}): Estimate {
  return {
    id,
    tenantId: 't',
    number: id,
    clientId: 'c',
    title: id,
    status: 'accepted',
    lines: [
      {
        id: `${id}-line`,
        catalogItemId: null,
        description: 'Trabajo',
        kind: 'labor',
        unit: 'ud',
        quantity: 1,
        unitPriceCents: 100_000,
        discountPercent: 0,
      },
    ],
    discountType: 'none',
    discountValue: 0,
    vatRate: 0,
    milestones: [],
    clauses: '',
    validUntil: '2026-12-31',
    createdAt: '2026-12-01',
    ...patch,
  } as Estimate
}

const payment = (estimateId: string, amountCents: number): LedgerEntry =>
  ({ id: `p-${estimateId}`, kind: 'income', estimateId, amountCents }) as LedgerEntry

describe('acceptedPendingInvoicing', () => {
  it('does not count again what is already invoiced', () => {
    // 1.000 € accepted, one invoice of 300 € (100 € collected): 700 € remain to invoice.
    expect(
      acceptedPendingInvoicing([estimate('a')], [{ estimateId: 'a', totalCents: 30_000 }], []),
    ).toBe(70_000)
  })

  it('uses the larger of invoiced and collected amounts and never goes negative', () => {
    const ledger = [payment('a', 40_000)]
    expect(acceptedPendingInvoicing([estimate('a')], [], ledger)).toBe(60_000)
    expect(
      acceptedPendingInvoicing([estimate('a')], [{ estimateId: 'a', totalCents: 150_000 }], []),
    ).toBe(0)
  })

  it('ignores sent estimates and maintenance contracts billed by period', () => {
    expect(
      acceptedPendingInvoicing(
        [estimate('s', { status: 'sent' }), estimate('c', { conversionDestination: 'contract' })],
        [],
        [],
      ),
    ).toBe(0)
  })
})

describe('latestEstimates', () => {
  it('orders by creation date regardless of load order and breaks ties deterministically', () => {
    const list = [
      estimate('b', { createdAt: '2026-12-01', number: 'P-1' }),
      estimate('a', { createdAt: '2026-12-05', number: 'P-2' }),
      estimate('c', { createdAt: '2026-12-05', number: 'P-3' }),
    ]
    expect(latestEstimates(list, 2).map((item) => item.id)).toEqual(['c', 'a'])
    expect(latestEstimates([...list].reverse(), 3).map((item) => item.id)).toEqual(['c', 'a', 'b'])
  })
})
