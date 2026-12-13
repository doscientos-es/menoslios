import { queryOptions } from '@tanstack/react-query'

import { listPendingReportReviews, loadReportReviewForVisit } from './report-review-actions'

/** Shares the `pending-report-reviews` prefix so reviewing a report refreshes it too. */
export const visitReportReviewQuery = (tenantId: string, visitId: string) =>
  queryOptions({
    queryKey: ['pending-report-reviews', tenantId, 'visit', visitId],
    queryFn: () => loadReportReviewForVisit(tenantId, visitId),
  })

export const pendingReportReviewsQuery = (tenantId: string, page = 0) =>
  queryOptions({
    queryKey: ['pending-report-reviews', tenantId, page],
    queryFn: () => listPendingReportReviews(tenantId, page),
  })
