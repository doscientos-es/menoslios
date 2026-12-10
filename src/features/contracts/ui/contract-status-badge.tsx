import { Badge } from '@doscientos/ui'

import { statusVariant } from '@/shared/domain/status'

import { contractStatusLabels, type ContractStatus } from '../domain/contract-status'

const variants = {
  draft: statusVariant('draft'),
  active: statusVariant('active'),
  paused: statusVariant('paused'),
  expired: statusVariant('expired'),
  canceled: statusVariant('canceled'),
} as const

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  return <Badge variant={variants[status]}>{contractStatusLabels[status]}</Badge>
}
