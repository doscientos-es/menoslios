import type { Client } from '@/shared/domain/types'

import { clientIdentifierKeys } from '../domain/client-identifiers'

export function findPotentialClientDuplicates(
  input: Pick<Client, 'taxId' | 'email' | 'phone'>,
  clients: readonly Client[],
  tenantId: string,
  editingId?: string,
): Array<{ client: Client; reasons: string[] }> {
  const keys = new Set(clientIdentifierKeys(input).map(({ key }) => key))
  if (!keys.size) return []
  return clients
    .filter((client) => client.tenantId === tenantId && client.id !== editingId)
    .flatMap((client) => {
      const reasons = clientIdentifierKeys(client)
        .filter(({ key }) => keys.has(key))
        .map(({ label }) => label)
      return reasons.length ? [{ client, reasons }] : []
    })
    .sort((a, b) => b.reasons.length - a.reasons.length)
    .slice(0, 5)
}
