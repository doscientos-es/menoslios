import { createFileRoute, useLocation } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { WorkOrderDetailPage } from '@/features/work-orders'
import { validateWorkOrderSearch } from '@/features/work-orders/domain/work-order-navigation'
import { workPlanNavigationSchema } from '@/shared/domain/mcp-work-review'

export const Route = createFileRoute('/trabajos/$workOrderId')({
  beforeLoad: requirePermission('work:read'),
  validateSearch: validateWorkOrderSearch,
  component: WorkOrderRoute,
})

function WorkOrderRoute() {
  const { workOrderId } = Route.useParams()
  const focusPlanning = useLocation({
    select: (location) => location.hash === 'planificacion',
  })
  const state = useLocation({ select: (location) => location.state })
  const result = workPlanNavigationSchema.safeParse(state)
  return (
    <WorkOrderDetailPage
      key={workOrderId}
      workOrderId={workOrderId}
      focusPlanning={focusPlanning}
      {...(result.success && { mcpPlanning: result.data.mcpWorkPlan })}
    />
  )
}
