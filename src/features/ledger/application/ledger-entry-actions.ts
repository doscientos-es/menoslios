import type { QueryClient } from '@tanstack/react-query'

import type { LedgerEntry } from '@/shared/domain/types'
import { synchronizeStoreSaves, updateTenantData } from '@/shared/store/store'

export async function saveLedgerEntry(entry: LedgerEntry, queryClient: QueryClient) {
  updateTenantData((data) => ({
    ...data,
    ledger: data.ledger.some((item) => item.id === entry.id)
      ? data.ledger.map((item) => (item.id === entry.id ? entry : item))
      : [entry, ...data.ledger],
  }))
  await synchronizeStoreSaves()
  void queryClient.invalidateQueries({ queryKey: ['payment-calendar', entry.tenantId] })
  void queryClient.invalidateQueries({ queryKey: ['ledger-list', entry.tenantId] })
  void queryClient.invalidateQueries({ queryKey: ['accounting-projects', entry.tenantId] })
}
