import { queryOptions } from '@tanstack/react-query'

import type { WorkBillingOrder } from '../domain/work-billing-queue'
import { listWorkBillingQueue } from '../infrastructure/work-billing-queue-repository'

export { workBillingReason } from '../domain/work-billing-queue'

export const workBillingQueueKey = (tenantId: string, userId: string) =>
  ['work-billing-queue', tenantId, userId] as const

export function workBillingQueueQuery(
  tenantId: string,
  userId: string,
  page = 0,
  workId?: string,
  order: WorkBillingOrder = 'prioridad',
) {
  return queryOptions({
    queryKey: [...workBillingQueueKey(tenantId, userId), page, workId ?? null, order],
    queryFn: () => listWorkBillingQueue(tenantId, page, workId, order),
    staleTime: 0,
    retry: false,
  })
}
