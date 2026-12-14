import { queryOptions } from '@tanstack/react-query'

import type { ProjectPlanningScope } from '../domain/project-planning'
import { listProjectCalendarVisits } from '../infrastructure/project-calendar-repository'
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

export const projectCalendarQuery = (
  tenantId: string,
  scope: ProjectPlanningScope,
  from: string,
  to: string,
) =>
  queryOptions({
    queryKey: ['project-calendar', tenantId, scope.kind, scope.id, from, to],
    queryFn: ({ signal }) => listProjectCalendarVisits(tenantId, scope, from, to, signal),
  })

export { saveProjectWorkReport }
export type {
  ProjectListFilters,
  ProjectOverview,
  ProjectReportInput,
  ProjectVisitOption,
  ProjectWorkReport,
} from '../infrastructure/project-repository'
