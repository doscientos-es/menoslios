import { createFileRoute, redirect } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { WorkOrdersPage } from '@/features/work-orders'
import { McpWorkReviewPage } from '@/features/work-orders/ui/mcp-work-review-page'

export const Route = createFileRoute('/trabajos/')({
  beforeLoad: (args) => {
    if (args.search.mcpReview) return requirePermission('work:write')(args)
  },
  loaderDeps: ({ search }) => ({ tab: search.tab, mcpReview: search.mcpReview }),
  loader: ({ deps }) => {
    if (!deps.mcpReview && deps.tab === 'contratados') {
      throw redirect({ to: '/contratos', search: { tab: 'trabajos' }, replace: true })
    }
  },
  component: WorkOrdersRoute,
})

function WorkOrdersRoute() {
  const { mcpReview } = Route.useSearch()
  return mcpReview ? <McpWorkReviewPage reviewId={mcpReview} /> : <WorkOrdersPage />
}
