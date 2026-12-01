import { createFileRoute } from '@tanstack/react-router'

import { can, useSession } from '@/features/auth'
import { EstimateEditorPage, EstimateEmailReviewDialog } from '@/features/estimates'
import { EstimateEditorLoading } from '@/features/estimates/ui/estimate-loading'
import { useTenantData } from '@/shared/store/store'

export const Route = createFileRoute('/presupuestos/$estimateId')({
  validateSearch: (search: Record<string, unknown>): { revisarEnvio?: true } =>
    search.revisarEnvio === true ? { revisarEnvio: true } : {},
  pendingComponent: EstimateEditorLoading,
  component: EditorRoute,
})

function EditorRoute() {
  const { estimateId } = Route.useParams()
  const { revisarEnvio } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { tenant, estimates } = useTenantData()
  const role = useSession()?.role
  const canReview =
    revisarEnvio === true &&
    can(role, 'estimates:write') &&
    estimates.some((record) => record.id === estimateId && record.tenantId === tenant.id)
  return (
    <>
      <EstimateEditorPage estimateId={estimateId} />
      {canReview ? (
        <EstimateEmailReviewDialog
          key={tenant.id + ':' + estimateId}
          tenantId={tenant.id}
          estimateId={estimateId}
          onClose={() => void navigate({ search: {}, replace: true })}
        />
      ) : null}
    </>
  )
}
