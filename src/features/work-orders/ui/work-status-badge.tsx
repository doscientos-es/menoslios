import { Badge } from '@doscientos/ui'

import { statusVariant } from '@/shared/domain/status'

import type { WorkOrderStatus } from '../application/work-order-actions'

export const workStatusLabels: Record<WorkOrderStatus, string> = {
  ready: 'Pendiente de programar',
  scheduled: 'Programado',
  in_progress: 'En curso',
  completed: 'Completado',
  canceled: 'Cancelado',
}

const variants = {
  ready: statusVariant('pending'),
  scheduled: statusVariant('scheduled'),
  in_progress: statusVariant('inProgress'),
  completed: statusVariant('completed'),
  canceled: statusVariant('canceled'),
} as const

export function WorkStatusBadge({
  status,
  hasPlannedStart = false,
}: {
  status: WorkOrderStatus
  hasPlannedStart?: boolean
}) {
  const label =
    status === 'ready' && hasPlannedStart ? 'Pendiente de iniciar' : workStatusLabels[status]
  return <Badge variant={variants[status]}>{label}</Badge>
}
