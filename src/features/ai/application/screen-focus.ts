import type { Client, Estimate } from '@/shared/domain/types'

import type { ScreenFocus } from '../domain/chat-tools'

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const clientPath = new RegExp(`^/clientes/(${uuid})(?:/|$)`, 'i')
const estimatePath = new RegExp(`^/presupuestos/(${uuid})(?:/|$)`, 'i')

/** The client or estimate whose page is open, so "su email" or "créale un presupuesto" has a referent. */
export function screenFocus(
  pathname: string,
  data: { clients: readonly Client[]; estimates: readonly Estimate[] },
  tenantId: string,
): ScreenFocus | null {
  const clientId = clientPath.exec(pathname)?.[1]
  if (clientId) {
    const client = data.clients.find((item) => item.id === clientId && item.tenantId === tenantId)
    return client ? { type: 'cliente', id: client.id, name: client.name.slice(0, 200) } : null
  }
  const estimateId = estimatePath.exec(pathname)?.[1]
  if (!estimateId) return null
  const estimate = data.estimates.find(
    (item) => item.id === estimateId && item.tenantId === tenantId,
  )
  return estimate
    ? {
        type: 'presupuesto',
        id: estimate.id,
        name: (estimate.title || estimate.number).slice(0, 200),
      }
    : null
}
