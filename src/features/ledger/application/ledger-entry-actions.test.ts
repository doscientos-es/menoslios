import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { LedgerEntry, TenantData } from '@/shared/domain/types'

const store = vi.hoisted(() => ({ data: { ledger: [] as LedgerEntry[] } }))
vi.mock('@/shared/store/store', () => ({
  updateTenantData: (fn: (data: TenantData) => TenantData) => {
    store.data = fn(store.data as TenantData)
  },
  synchronizeStoreSaves: () => Promise.resolve(),
}))

import { saveLedgerEntry } from './ledger-entry-actions'

const entry: LedgerEntry = {
  id: 'one',
  tenantId: 'company',
  kind: 'expense',
  date: '2026-01-01',
  concept: 'Material',
  category: 'Compras',
  amountCents: 1000,
  vatRate: 21,
  estimateId: null,
  milestoneId: null,
}
const queryClient = { invalidateQueries: vi.fn() } as never

describe('saveLedgerEntry', () => {
  beforeEach(() => {
    store.data = { ledger: [] }
  })

  it('creates a new movement and updates an existing one without duplicating it', async () => {
    await saveLedgerEntry(entry, queryClient)
    await saveLedgerEntry(
      { ...entry, concept: 'Material actualizado', amountCents: 1200 },
      queryClient,
    )
    expect(store.data.ledger).toHaveLength(1)
    expect(store.data.ledger[0]).toMatchObject({
      id: 'one',
      concept: 'Material actualizado',
      amountCents: 1200,
    })
  })
})
