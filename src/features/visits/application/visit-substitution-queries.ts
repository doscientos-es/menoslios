import { queryOptions } from '@tanstack/react-query'

import { listSubstitutionSlots } from '../infrastructure/visit-substitution-repository'
import type { VisitSummary } from './visit-actions'

export const substitutionSlotsQuery = (
  tenantId: string,
  visit: VisitSummary,
  proposedStartAt: string,
  proposedEndAt: string,
  isNewVisit = false,
) =>
  queryOptions({
    queryKey: [
      'office-visits',
      tenantId,
      'substitution',
      visit.id,
      visit.updated_at,
      isNewVisit,
      proposedStartAt,
      proposedEndAt,
    ],
    queryFn: () =>
      listSubstitutionSlots(tenantId, isNewVisit ? null : visit.id, proposedStartAt, proposedEndAt),
  })
