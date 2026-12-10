import { createFileRoute } from '@tanstack/react-router'

import { can, useSession } from '@/features/auth'
import { EstimateEditorPage, EstimateEmailReviewDialog } from '@/features/estimates'
import { validateEstimateSearch } from '@/features/estimates/domain/estimate-navigation'
import { EstimateEditorLoading } from '@/features/estimates/ui/estimate-loading'
import { useTenantData } from '@/shared/store/store'

export const Route = createFileRoute('/presupuestos/$estimateId')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...validateEstimateSearch(search),
    ...(search.revisarEnvio === true ? { revisarEnvio: true as const } : {}),
  }),
  pendingComponent: EstimateEditorLoading,
  component: EditorRoute,
})

function EditorRoute() {
  const { estimateId } = Route.useParams()
  const { revisarEnvio, seccion } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { tenant, estimates } = useTenantData()
  const role = useSession()?.role
  const canReview =
    revisarEnvio === true &&
    can(role, 'estimates:write') &&
    estimates.some((record) => record.id === estimateId && record.tenantId === tenant.id)
  return (
    <>
      <EstimateEditorPage estimateId={estimateId} {...(seccion ? { section: seccion } : {})} />
      {canReview ? (
        <EstimateEmailReviewDialog
          key={tenant.id + ':' + estimateId}
          tenantId={tenant.id}
          estimateId={estimateId}
          onClose={() =>
            void navigate({
              search: (previous) => (previous.seccion ? { seccion: previous.seccion } : {}),
              replace: true,
            })
          }
        />
      ) : null}
    </>
  )
}
