import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { ContractDetailPage } from '@/features/contracts'
import { validateContractSearch } from '@/features/contracts/domain/contract-navigation'

export const Route = createFileRoute('/contratos/$contractId')({
  beforeLoad: requirePermission('contracts:read'),
  validateSearch: validateContractSearch,
  component: ContractRoute,
})

function ContractRoute() {
  const { contractId } = Route.useParams()
  return <ContractDetailPage contractId={contractId} />
}
