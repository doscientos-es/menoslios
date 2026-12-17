import { queryOptions } from '@tanstack/react-query'

import {
  listProjects,
  loadProject,
  saveProjectWorkReport,
  type ProjectListFilters,
} from '../infrastructure/project-repository'

export const projectsQuery = (tenantId: string, filters: ProjectListFilters) =>
  queryOptions({
    queryKey: ['projects', tenantId, filters],
    queryFn: () => listProjects(tenantId, filters),
    staleTime: 30_000,
    retry: false,
  })

export const projectQuery = (tenantId: string, estimateId: string) =>
  queryOptions({
    queryKey: ['project', tenantId, estimateId],
    queryFn: () => loadProject(tenantId, estimateId),
    retry: false,
  })

export { saveProjectWorkReport }
export type {
  ProjectListFilters,
  ProjectOverview,
  ProjectReportInput,
  ProjectVisitOption,
  ProjectWorkReport,
} from '../infrastructure/project-repository'

export {
  listProjectDraftInvoices,
  listProjectIssuedInvoices,
  type ProjectDraftOffsets,
  type ProjectInvoiceScope,
} from '../infrastructure/project-invoice-repository'
