import { Badge } from '@doscientos/ui'

import { statusVariant } from '@/shared/domain/status'

import type { EstimateStatus } from '../domain/types'

const config: Record<EstimateStatus, { label: string; variant: ReturnType<typeof statusVariant> }> =
  {
    draft: { label: 'Borrador', variant: statusVariant('draft') },
    sent: { label: 'Publicado', variant: statusVariant('sent') },
    accepted: { label: 'Aceptado', variant: statusVariant('accepted') },
    rejected: { label: 'Rechazado', variant: statusVariant('rejected') },
  }

export function StatusBadge({ status }: { status: EstimateStatus }) {
  const { label, variant } = config[status]
  return (
    <Badge variant={variant}>
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      {label}
    </Badge>
  )
}

export const statusLabels = Object.fromEntries(
  Object.entries(config).map(([key, value]) => [key, value.label]),
) as Record<EstimateStatus, string>
