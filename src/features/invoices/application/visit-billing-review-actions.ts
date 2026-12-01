import { queryOptions } from '@tanstack/react-query'

import { listVisitBillingReviews } from '../infrastructure/visit-billing-review-repository'

export {
  decideVisitBillingReview,
  findIssuedVisitInvoice,
  setVisitInvoiceCoverage,
  type CoverageInvoice,
  listVisitBillingReviews,
  type VisitBillingReview,
} from '../infrastructure/visit-billing-review-repository'

export function visitBillingReviewsQuery(
  tenantId: string,
  userId: string,
  mode: 'open' | 'linked' = 'open',
  page = 0,
  visitId?: string,
) {
  return queryOptions({
    queryKey: ['visit-billing-reviews', tenantId, userId, mode, page, visitId ?? null],
    queryFn: () => listVisitBillingReviews(tenantId, page, mode, visitId),
    staleTime: 0,
    retry: false,
  })
}
