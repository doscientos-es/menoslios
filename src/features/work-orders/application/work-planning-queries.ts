import type { QueryClient } from '@tanstack/react-query'

import { loadWorkOrder } from './work-order-actions'

export const workOrderQuery = (tenantId: string, workOrderId: string) => ({
  queryKey: ['work-order', tenantId, workOrderId] as const,
  queryFn: () => loadWorkOrder(tenantId, workOrderId),
})

export async function refreshWorkPlanningQueries(
  queryClient: QueryClient,
  tenantId: string,
  workOrderId: string,
  originEstimateId: string | null,
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: workOrderQuery(tenantId, workOrderId).queryKey }),
    queryClient.invalidateQueries({ queryKey: ['work-orders', tenantId] }),
    queryClient.invalidateQueries({ queryKey: ['work-plans-all-day', tenantId] }),
    queryClient.invalidateQueries({ queryKey: ['work-plans-timed', tenantId] }),
    ...(originEstimateId
      ? [
          queryClient.invalidateQueries({ queryKey: ['project', tenantId, originEstimateId] }),
          queryClient.invalidateQueries({ queryKey: ['projects', tenantId] }),
        ]
      : []),
  ])
}
