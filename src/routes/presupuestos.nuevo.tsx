import { createFileRoute, Navigate } from '@tanstack/react-router'
import { useState } from 'react'

import { useEstimateReviews } from '@/features/ai'
import { requirePermission } from '@/features/auth'
import { EstimateCreatePage } from '@/features/estimates/ui/estimate-create-page'
import { EstimateEditorLoading } from '@/features/estimates/ui/estimate-loading'
import { useSaveStatus, useTenantData } from '@/shared/store/store'
import { PageNotFound } from '@/shared/ui/page-states'

export const Route = createFileRoute('/presupuestos/nuevo')({
  beforeLoad: requirePermission('estimates:write'),
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.review === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(search.review)
      ? { review: search.review }
      : {}),
    clientId: typeof search.clientId === 'string' ? search.clientId : '',
    title: typeof search.title === 'string' ? search.title : '',
    format: search.format === 'table' ? ('table' as const) : ('sections' as const),
    purpose: search.purpose === 'work' ? ('work' as const) : ('contract' as const),
  }),
  pendingComponent: EstimateEditorLoading,
  component: CreateRoute,
})

function CreateRoute() {
  const search = Route.useSearch()
  return <EstimateReviewEntry key={search.review ?? 'new-estimate'} search={search} />
}

function EstimateReviewEntry({ search }: { search: ReturnType<typeof Route.useSearch> }) {
  const reviews = useEstimateReviews()
  const { tenant, estimates } = useTenantData()
  const saveStatus = useSaveStatus()
  const review = search.review ? reviews?.byDraftId(search.review) : undefined
  // Only recover an estimate that already existed when opening this link.
  // The editor owns navigation once its asynchronous save actually succeeds.
  const [alreadySaved] = useState(
    () =>
      saveStatus.state === 'saved' &&
      estimates.some((item) => item.id === search.review && item.tenantId === tenant.id),
  )
  if (search.review && (review?.saved || alreadySaved)) {
    return (
      <Navigate to="/presupuestos/$estimateId" params={{ estimateId: search.review }} replace />
    )
  }
  if (search.review && !review) {
    return (
      <PageNotFound
        title="Esta propuesta ya no está disponible"
        description="Comprueba si ya guardaste el borrador. Si no, vuelve al chat para preparar otra propuesta."
        backTo="/presupuestos"
        backLabel="Ver mis presupuestos"
      />
    )
  }
  return (
    <EstimateCreatePage
      key={review?.draftId ?? 'new-estimate'}
      {...search}
      {...(review && reviews
        ? {
            proposal: review.proposal,
            proposalDraftId: review.draftId,
            onProposalSaved: reviews.markSaved,
          }
        : {})}
    />
  )
}
