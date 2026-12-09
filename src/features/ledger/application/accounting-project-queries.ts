import { queryOptions } from '@tanstack/react-query'

import {
  listAccountingProjects,
  loadAccountingProjectTargets,
  loadProjectFinancials,
  loadProjectSummary,
} from './accounting-project-actions'

export const accountingProjectsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['accounting-projects', tenantId],
    queryFn: () => listAccountingProjects(tenantId),
  })

export const projectFinancialsQuery = (tenantId: string, estimateId: string) =>
  queryOptions({
    queryKey: ['accounting-projects', tenantId, 'financials', estimateId],
    queryFn: async () =>
      loadProjectFinancials(tenantId, {
        id: estimateId,
        targets: await loadAccountingProjectTargets(tenantId, estimateId),
      }),
  })

export const projectSummaryQuery = (tenantId: string, estimateId: string) =>
  queryOptions({
    queryKey: ['accounting-projects', tenantId, 'summary', estimateId],
    queryFn: async () =>
      loadProjectSummary(tenantId, {
        id: estimateId,
        targets: await loadAccountingProjectTargets(tenantId, estimateId),
      }),
  })
