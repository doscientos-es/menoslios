import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Navigate, redirect } from '@tanstack/react-router'
import { useState } from 'react'

import { useEstimateReviews } from '@/features/ai'
import { requirePermission, useSession } from '@/features/auth'
import { validateEstimateSearch } from '@/features/estimates/domain/estimate-navigation'
import { mcpEstimateReviewQuery } from '@/features/estimates/infrastructure/mcp-estimate-review'
import { EstimateCreatePage } from '@/features/estimates/ui/estimate-create-page'
import { EstimateEditorLoading } from '@/features/estimates/ui/estimate-loading'
import { useSaveStatus, useTenantData } from '@/shared/store/store'
import { PageNotFound } from '@/shared/ui/page-states'

export const Route = createFileRoute('/presupuestos/nuevo')({
  beforeLoad: (args) => {
    if (args.search.mcpReview && !args.context.session) {
      throw redirect({ to: '/entrar', search: { redirect: args.location.href }, replace: true })
    }
    return requirePermission('estimates:write')(args)
  },
  validateSearch: (search: Record<string, unknown>) => ({
    ...validateEstimateSearch(search),
    ...(typeof search.review === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(search.review)
      ? { review: search.review }
      : {}),
    ...(typeof search.mcpReview === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(search.mcpReview)
      ? { mcpReview: search.mcpReview }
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
  const session = useSession()
  if (search.mcpReview)
    return (
      <McpEstimateReviewEntry
        key={JSON.stringify([session?.userId, session?.tenantId, search.mcpReview])}
        reviewId={search.mcpReview}
      />
    )
  return <EstimateReviewEntry key={search.review ?? 'new-estimate'} search={search} />
}

function McpEstimateReviewEntry({ reviewId }: { reviewId: string }) {
  const session = useSession()
  const { tenant, estimates } = useTenantData()
  const saveStatus = useSaveStatus()
  const [alreadySaved] = useState(
    () =>
      saveStatus.state === 'saved' &&
      estimates.some((item) => item.id === reviewId && item.tenantId === tenant.id),
  )
  const review = useQuery({
    ...mcpEstimateReviewQuery(reviewId, tenant.id, session?.userId),
    enabled: !alreadySaved && Boolean(session?.userId),
  })
  if (alreadySaved)
    return <Navigate to="/presupuestos/$estimateId" params={{ estimateId: reviewId }} replace />
  if (review.isFetching && !review.data) return <EstimateEditorLoading />
  if (!review.data)
    return (
      <PageNotFound
        title="No se pudo abrir la propuesta de ChatGPT"
        description="Comprueba que estás en la misma empresa y con la misma cuenta. Puedes volver a abrir el enlace o pedir otra propuesta en ChatGPT si ha caducado."
        backTo="/presupuestos"
        backLabel="Ver mis presupuestos"
      />
    )
  return (
    <EstimateCreatePage
      proposal={review.data}
      proposalDraftId={reviewId}
      format="table"
      purpose="work"
    />
  )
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
      section={search.seccion}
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
