import { queryOptions } from '@tanstack/react-query'

import { loadMcpVisitReportReview } from '../infrastructure/mcp-visit-report-review'

export const mcpVisitReportQuery = (
  reviewId: string | undefined,
  companyId: string | undefined,
  userId: string | undefined,
) =>
  queryOptions({
    queryKey: ['mcp-visit-report-review', reviewId, companyId, userId],
    enabled: Boolean(reviewId && companyId && userId),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      reviewId && companyId && userId
        ? loadMcpVisitReportReview(reviewId, companyId, userId, signal)
        : Promise.resolve(null),
  })
