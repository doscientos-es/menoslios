import { queryOptions } from '@tanstack/react-query'

import { listPendingReportReviews } from './report-review-actions'

export const pendingReportReviewsQuery = (tenantId: string, page = 0) =>
  queryOptions({
    queryKey: ['pending-report-reviews', tenantId, page],
    queryFn: () => listPendingReportReviews(tenantId, page),
  })
