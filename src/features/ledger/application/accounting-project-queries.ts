import { queryOptions } from '@tanstack/react-query'

import type { AccountingProject } from '../domain/accounting-project'
import {
  listAccountingProjects,
  loadProjectFinancials,
  loadProjectSummary,
} from './accounting-project-actions'

export const accountingProjectsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['accounting-projects', tenantId],
    queryFn: () => listAccountingProjects(tenantId),
  })

export const projectFinancialsQuery = (tenantId: string, project: AccountingProject) =>
  queryOptions({
    queryKey: ['accounting-projects', tenantId, 'financials', project.id, project.targets],
    queryFn: () => loadProjectFinancials(tenantId, project),
  })

export const projectSummaryQuery = (tenantId: string, project: AccountingProject) =>
  queryOptions({
    queryKey: ['accounting-projects', tenantId, 'summary', project.id, project.targets],
    queryFn: () => loadProjectSummary(tenantId, project),
  })
