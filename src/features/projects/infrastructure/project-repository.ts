import { estimateTotals } from '@/shared/domain/estimate'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { containsSearchPattern } from '@/shared/lib/supabase/search-pattern'
import { estimateFromRow, type EstimateRow } from '@/shared/store/supabase-mappers'

import {
  projectProgressPercent,
  projectStatusFromDestination,
  type ProjectStatus,
} from '../domain/project-progress'

export type ProjectType = 'work' | 'contract'
export type ProjectStateFilter =
  | 'active'
  | 'pending'
  | 'planned'
  | 'in_progress'
  | 'completed'
  | 'canceled'
  | 'all'

export type ProjectListFilters = {
  page: number
  pageSize: number
  query?: string
  state?: ProjectStateFilter
  type?: ProjectType | 'all'
  assigneeId?: string
}

export type ProjectOverview = {
  estimateId: string
  tenantId: string
  clientId: string
  estimateNumber: string
  title: string
  clientName: string
  clientAddress: string | null
  acceptedAt: string
  conversionDestination: ProjectType
  destination: ProjectType | null
  targetId: string | null
  workOrderId: string | null
  workKind: string | null
  workStatus: string | null
  responsibleUserId: string | null
  workTeamId: string | null
  plannedStartAt: string | null
  plannedEndAt: string | null
  actualStartAt: string | null
  actualEndAt: string | null
  contractId: string | null
  contractStatus: string | null
  contractStartsOn: string | null
  contractEndsOn: string | null
  contractResponsibleUserId: string | null
  status: ProjectStatus
  progressPercent: number | null
  acceptedNetCents: number
  progressBasis: 'amount' | 'equal' | 'recurring' | 'none'
}

type ProjectOverviewRow = {
  estimate_id: string
  tenant_id: string
  client_id: string
  estimate_number: string
  title: string
  client_name: string
  client_address: string | null
  accepted_at: string
  conversion_destination: ProjectType
  destination: ProjectType | null
  target_id: string | null
  work_order_id: string | null
  work_kind: string | null
  work_status: string | null
  responsible_user_id: string | null
  work_team_id: string | null
  planned_start_at: string | null
  planned_end_at: string | null
  actual_start_at: string | null
  actual_end_at: string | null
  contract_id: string | null
  contract_status: string | null
  contract_starts_on: string | null
  contract_ends_on: string | null
  contract_responsible_user_id: string | null
}

function mapOverview(row: ProjectOverviewRow): ProjectOverview {
  return {
    estimateId: row.estimate_id,
    tenantId: row.tenant_id,
    clientId: row.client_id,
    estimateNumber: row.estimate_number,
    title: row.title,
    clientName: row.client_name,
    clientAddress: row.client_address,
    acceptedAt: row.accepted_at,
    conversionDestination: row.conversion_destination,
    destination: row.destination,
    targetId: row.target_id,
    workOrderId: row.work_order_id,
    workKind: row.work_kind,
    workStatus: row.work_status,
    responsibleUserId: row.responsible_user_id,
    workTeamId: row.work_team_id,
    plannedStartAt: row.planned_start_at,
    plannedEndAt: row.planned_end_at,
    actualStartAt: row.actual_start_at,
    actualEndAt: row.actual_end_at,
    contractId: row.contract_id,
    contractStatus: row.contract_status,
    contractStartsOn: row.contract_starts_on,
    contractEndsOn: row.contract_ends_on,
    contractResponsibleUserId: row.contract_responsible_user_id,
    status: projectStatusFromDestination(
      row.destination
        ? {
            destination: row.destination,
            workStatus: row.work_status,
            contractStatus: row.contract_status,
          }
        : null,
    ),
    progressPercent: null,
    acceptedNetCents: 0,
    progressBasis: row.conversion_destination === 'contract' ? 'recurring' : 'none',
  }
}

export async function listProjects(tenantId: string, filters: ProjectListFilters) {
  const db = createBrowserSupabaseClient()
  let query = db
    .from('accepted_project_overview')
    .select('*', { count: 'exact' })
    .eq('tenant_id', tenantId)

  const term = filters.query?.trim()
  if (term) {
    const { logicPattern } = containsSearchPattern(term)
    query = query.or(
      [
        `title.ilike.${logicPattern}`,
        `client_name.ilike.${logicPattern}`,
        `estimate_number.ilike.${logicPattern}`,
      ].join(','),
    )
  }
  if (filters.type && filters.type !== 'all')
    query = query.eq('conversion_destination', filters.type)
  if (filters.assigneeId) {
    query = query.or(
      `responsible_user_id.eq.${filters.assigneeId},contract_responsible_user_id.eq.${filters.assigneeId}`,
    )
  }
  if (filters.state === 'active')
    query = query.in('project_status', ['pending', 'planned', 'in_progress'])
  if (filters.state === 'pending' || filters.state === 'planned' || filters.state === 'in_progress')
    query = query.eq('project_status', filters.state)
  if (filters.state === 'completed') query = query.eq('project_status', 'completed')
  if (filters.state === 'canceled') query = query.eq('project_status', 'canceled')

  const { data, count, error } = await query
    .order('accepted_at', { ascending: false })
    .order('estimate_id', { ascending: false })
    .range(filters.page * filters.pageSize, (filters.page + 1) * filters.pageSize - 1)
  if (error) throw new Error(error.message)
  const items = ((data ?? []) as unknown as ProjectOverviewRow[]).map(mapOverview)
  const estimateIds = items.map((item) => item.estimateId)
  if (estimateIds.length === 0) return { items, count: count ?? 0, pageSize: filters.pageSize }

  const workIds = items
    .filter((item) => item.conversionDestination === 'work')
    .map((item) => item.estimateId)
  const [estimatesResult, progressResult] = await Promise.all([
    db
      .from('estimates')
      .select('*,estimate_lines(*)')
      .eq('tenant_id', tenantId)
      .in('id', estimateIds),
    workIds.length
      ? db
          .from('project_progress_summary')
          .select('estimate_id,lines')
          .eq('tenant_id', tenantId)
          .in('estimate_id', workIds)
      : { data: [], error: null },
  ])
  if (estimatesResult.error) throw new Error(estimatesResult.error.message)
  if (progressResult.error) throw new Error(progressResult.error.message)
  const estimatesById = new Map(
    ((estimatesResult.data ?? []) as unknown as EstimateRow[]).map((row) => [
      String(row.id),
      estimateFromRow(row),
    ]),
  )
  const progressByEstimate = new Map(
    (
      (progressResult.data ?? []) as unknown as Array<{
        estimate_id: string
        lines: Array<{ estimate_line_id: string; progress_percent: number }> | null
      }>
    ).map((row) => [row.estimate_id, row.lines ?? []]),
  )
  for (const project of items) {
    const estimate = estimatesById.get(project.estimateId)
    if (!estimate) continue
    project.acceptedNetCents = estimateTotals(estimate).subtotalCents
    if (project.conversionDestination === 'contract') continue
    project.progressPercent = projectProgressPercent(
      estimate.lines,
      (progressByEstimate.get(project.estimateId) ?? []).map((line) => ({
        estimateLineId: line.estimate_line_id,
        progressPercent: Number(line.progress_percent),
      })),
    )
    project.progressBasis = project.acceptedNetCents > 0 ? 'amount' : 'equal'
  }
  return {
    items,
    count: count ?? 0,
    pageSize: filters.pageSize,
  }
}

export type ProjectReportLine = {
  estimateLineId: string
  description: string
  quantity: number
  unit: string
  previousPercent: number
  progressPercent: number
  notes: string
  correctionReason: string
}

export type ProjectWorkReport = {
  id: string
  reportDate: string
  status: 'draft' | 'confirmed'
  revision: number
  confirmedSequence: number | null
  hours: number
  materials: string
  notes: string
  incidents: string
  nextSteps: string
  actorId: string
  visitId: string | null
  createdAt: string
  confirmedAt: string | null
  lines: ProjectReportLine[]
}

export type ProjectVisitOption = {
  id: string
  scheduledStartAt: string
  status: string
}

export async function loadProject(tenantId: string, estimateId: string) {
  const db = createBrowserSupabaseClient()
  const [overviewResult, estimateResult, reportsResult] = await Promise.all([
    db
      .from('accepted_project_overview')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('estimate_id', estimateId)
      .maybeSingle(),
    db
      .from('estimates')
      .select('*,estimate_lines(*),estimate_milestones(*),clients(name,address)')
      .eq('tenant_id', tenantId)
      .eq('id', estimateId)
      .eq('status', 'accepted')
      .maybeSingle(),
    db
      .from('project_work_reports')
      .select(
        'id,report_date,status,revision,confirmed_sequence,hours,materials,notes,incidents,next_steps,actor_id,visit_id,created_at,confirmed_at,project_work_report_lines(estimate_line_id,line_snapshot,previous_percent,progress_percent,notes,correction_reason)',
      )
      .eq('tenant_id', tenantId)
      .eq('estimate_id', estimateId)
      .order('created_at', { ascending: false }),
  ])
  if (overviewResult.error) throw new Error(overviewResult.error.message)
  if (estimateResult.error) throw new Error(estimateResult.error.message)
  if (reportsResult.error) throw new Error(reportsResult.error.message)
  if (!overviewResult.data || !estimateResult.data) throw new Error('Proyecto no encontrado.')

  const row = estimateResult.data as unknown as EstimateRow & {
    clients: { name: string; address: string | null } | null
  }
  const estimate = estimateFromRow(row)
  const rawReports = (reportsResult.data ?? []) as unknown as Array<{
    id: string
    report_date: string
    status: 'draft' | 'confirmed'
    revision: number
    confirmed_sequence: number | null
    hours: number
    materials: string
    notes: string
    incidents: string
    next_steps: string
    actor_id: string
    visit_id: string | null
    created_at: string
    confirmed_at: string | null
    project_work_report_lines: Array<{
      estimate_line_id: string
      line_snapshot: { description?: string; quantity?: number; unit?: string }
      previous_percent: number
      progress_percent: number
      notes: string
      correction_reason: string
    }> | null
  }>
  const reports: ProjectWorkReport[] = rawReports.map((report) => ({
    id: report.id,
    reportDate: report.report_date,
    status: report.status,
    revision: report.revision,
    confirmedSequence: report.confirmed_sequence,
    hours: Number(report.hours),
    materials: report.materials,
    notes: report.notes,
    incidents: report.incidents,
    nextSteps: report.next_steps,
    actorId: report.actor_id,
    visitId: report.visit_id,
    createdAt: report.created_at,
    confirmedAt: report.confirmed_at,
    lines: (report.project_work_report_lines ?? []).map((line) => ({
      estimateLineId: line.estimate_line_id,
      description: line.line_snapshot.description ?? 'Partida',
      quantity: Number(line.line_snapshot.quantity ?? 0),
      unit: line.line_snapshot.unit ?? 'ud',
      previousPercent: Number(line.previous_percent),
      progressPercent: Number(line.progress_percent),
      notes: line.notes,
      correctionReason: line.correction_reason,
    })),
  }))

  let visits: ProjectVisitOption[] = []
  if (overviewResult.data.work_order_id) {
    const visitsResult = await db
      .from('service_visits')
      .select('id,scheduled_start_at,status')
      .eq('tenant_id', tenantId)
      .eq('work_order_id', overviewResult.data.work_order_id)
      .order('scheduled_start_at', { ascending: false })
    if (visitsResult.error) throw new Error(visitsResult.error.message)
    visits = (visitsResult.data ?? []).map((visit) => ({
      id: visit.id,
      scheduledStartAt: visit.scheduled_start_at,
      status: visit.status,
    }))
  }

  return {
    overview: mapOverview(overviewResult.data as unknown as ProjectOverviewRow),
    estimate,
    client: row.clients,
    acceptedNetCents: estimateTotals(estimate).subtotalCents,
    reports,
    visits,
  }
}

export type ProjectReportInput = {
  tenantId: string
  estimateId: string
  reportId: string | null
  workOrderId: string | null
  visitId: string | null
  reportDate: string
  expectedRevision: number
  expectedProgressSequence: number
  status: 'draft' | 'confirmed'
  hours: number
  materials: string
  lines: Array<{
    lineId: string
    progressPercent: number
    notes: string
    correctionReason: string
  }>
  notes: string
  incidents: string
  nextSteps: string
  operationId: string
}

export async function saveProjectWorkReport(input: ProjectReportInput) {
  const { data, error } = await createBrowserSupabaseClient().rpc('save_project_work_report', {
    p_tenant_id: input.tenantId,
    p_estimate_id: input.estimateId,
    p_report_id: input.reportId,
    p_work_order_id: input.workOrderId,
    p_visit_id: input.visitId,
    p_report_date: input.reportDate,
    p_expected_revision: input.expectedRevision,
    p_expected_progress_sequence: input.expectedProgressSequence,
    p_status: input.status,
    p_lines: input.lines,
    p_hours: input.hours,
    p_materials: input.materials,
    p_notes: input.notes,
    p_incidents: input.incidents,
    p_next_steps: input.nextSteps,
    p_operation_id: input.operationId,
  })
  if (error) throw new Error(error.message, { cause: error.code })
  if (!data || typeof data !== 'object' || !('id' in data) || typeof data.id !== 'string')
    throw new Error('La respuesta no confirma que se haya guardado el parte.')
  return data as { id: string; revision: number; progressSequence?: number; status: string }
}
