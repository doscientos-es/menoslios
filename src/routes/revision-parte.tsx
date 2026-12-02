import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { requirePermission } from '@/features/auth'
import { McpVisitReportPage } from '@/features/visits/ui/mcp-visit-report-page'

const reviewSearch = z.object({ review: z.string().uuid().optional().catch(undefined) })

export const Route = createFileRoute('/revision-parte')({
  beforeLoad: requirePermission('visits:assigned'),
  validateSearch: (search) => reviewSearch.parse(search),
  component: VisitReportReviewRoute,
})

function VisitReportReviewRoute() {
  const { review } = Route.useSearch()
  const { session } = Route.useRouteContext()
  return (
    <McpVisitReportPage
      key={JSON.stringify([session?.tenantId, session?.userId, review])}
      reviewId={review}
    />
  )
}
