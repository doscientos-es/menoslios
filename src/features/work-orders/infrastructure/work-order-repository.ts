import type { Estimate } from '@/shared/domain/types'
import { moveDays } from '@/shared/lib/date-range'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { estimateFromRow, type EstimateRow } from '@/shared/store/supabase-mappers'

import type { WorkSearch } from '../domain/work-search'

export type WorkOrderStatus = 'ready' | 'scheduled' | 'in_progress' | 'completed' | 'canceled'

export type WorkOrder = {
  id: string
  tenant_id: string
  client_id: string
  origin_estimate_id: string | null
  location_id: string | null
  asset_id: string | null
  title: string
  description: string
  responsible_user_id: string | null
  work_team_id: string | null
  planned_start_at: string | null
  planned_end_at: string | null
  planned_all_day?: boolean
  actual_start_at: string | null
  actual_end_at: string | null
  kind: 'installation' | 'repair' | 'maintenance' | 'other'
  status: WorkOrderStatus
  created_at: string
  updated_at: string
}

export type WorkOrderEvent = {
  id: string
  kind:
    | 'created'
    | 'status_changed'
    | 'plan_changed'
    | 'phase_added'
    | 'task_added'
    | 'task_status_changed'
    | 'checklist_item_added'
    | 'checklist_item_changed'
  payload: { from?: WorkOrderStatus; to?: WorkOrderStatus }
  occurred_at: string
}

export type WorkOrderDetail = WorkOrder & {
  originKind: 'estimate' | 'manual' | 'incident'
  originIncidentId: string | null
  scope: Estimate | null
  customerName: string
  customerAddress: string | null
  locationName: string | null
  acceptance: {
    mode: 'public_link' | 'office_manual' | 'legacy_unverified'
    responded_at: string | null
    responded_by: string | null
    evidence_description?: string | null
  } | null
  publicationSource: 'publication' | 'migration' | null
  events: WorkOrderEvent[]
}

const workColumns =
  'id,tenant_id,client_id,origin_estimate_id,location_id,asset_id,title,description,responsible_user_id,work_team_id,planned_start_at,planned_end_at,planned_all_day,actual_start_at,actual_end_at,kind,status,created_at,updated_at'

export async function listWorkOrders(
  tenantId: string,
  page: number,
  pageSize = 20,
  filters: WorkSearch = {},
) {
  let query = createBrowserSupabaseClient()
    .from('work_orders')
    .select(workColumns, { count: 'exact' })
    .eq('tenant_id', tenantId)
  if (filters.equipo === 'unassigned') query = query.is('work_team_id', null)
  else if (filters.equipo) query = query.eq('work_team_id', filters.equipo)
  if (filters.estado) query = query.eq('status', filters.estado)
  if (filters.sinProgramar === 'si') query = query.is('planned_start_at', null)
  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize - 1)
  if (error) throw new Error(error.message)
  return { items: (data ?? []) as WorkOrder[], count: count ?? 0, pageSize }
}

export async function countWorkOrdersPendingScheduling(tenantId: string) {
  const { count, error } = await createBrowserSupabaseClient()
    .from('work_orders')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('status', 'ready')
    .is('planned_start_at', null)
    .range(0, 0)
  if (error) throw new Error(error.message)
  return count ?? 0
}

export async function findWorkOrderForEstimate(tenantId: string, estimateId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('work_orders')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('origin_estimate_id', estimateId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data?.id as string | undefined
}

export async function loadWorkOrder(tenantId: string, workOrderId: string) {
  const db = createBrowserSupabaseClient()
  const { data, error } = await db
    .from('work_orders')
    .select(`${workColumns},source_snapshot`)
    .eq('tenant_id', tenantId)
    .eq('id', workOrderId)
    .maybeSingle()
  if (error || !data) throw new Error(error?.message ?? 'Trabajo no encontrado.')
  const snapshot = data.source_snapshot as {
    estimate?: EstimateRow
    client?: { name?: string; address?: string }
    location?: { name?: string } | null
    origin_kind?: 'manual' | 'incident'
    incident_id?: string
    acceptance?: WorkOrderDetail['acceptance']
    publication_source?: WorkOrderDetail['publicationSource']
  }
  if (
    !(snapshot.estimate && snapshot.acceptance) &&
    snapshot.origin_kind !== 'manual' &&
    !(snapshot.origin_kind === 'incident' && snapshot.incident_id)
  )
    throw new Error('El origen aceptado del trabajo está incompleto.')
  const { data: history, error: historyError } = await db
    .from('work_order_events')
    .select('id,kind,payload,occurred_at')
    .eq('tenant_id', tenantId)
    .eq('work_order_id', workOrderId)
    .order('occurred_at', { ascending: false })
    .limit(50)
  if (historyError) throw new Error(historyError.message)
  const { source_snapshot: _snapshot, ...row } = data
  return {
    ...(row as WorkOrder),
    originKind: snapshot.origin_kind ?? 'estimate',
    originIncidentId: snapshot.origin_kind === 'incident' ? (snapshot.incident_id ?? null) : null,
    scope: snapshot.estimate ? estimateFromRow(snapshot.estimate) : null,
    customerName: snapshot.client?.name ?? '',
    customerAddress: snapshot.client?.address ?? null,
    locationName: snapshot.location?.name ?? null,
    acceptance: snapshot.acceptance ?? null,
    publicationSource: snapshot.estimate ? (snapshot.publication_source ?? 'migration') : null,
    events: (history ?? []) as WorkOrderEvent[],
  } satisfies WorkOrderDetail
}

export type WorkTargetOptions = {
  locations: Array<{ id: string; name: string; address: string; timezone: string }>
}

export async function loadWorkTargetOptions(
  tenantId: string,
  clientId: string,
  { createPrimaryLocation = true } = {},
): Promise<WorkTargetOptions> {
  const db = createBrowserSupabaseClient()
  const { data: existingLocations, error: locationError } = await db
    .from('service_locations')
    .select('id,name,address,timezone')
    .eq('tenant_id', tenantId)
    .eq('client_id', clientId)
    .eq('active', true)
    .in('kind', ['service', 'both'])
    .order('name')
  if (locationError) throw new Error(locationError.message)
  if (existingLocations?.length || !createPrimaryLocation)
    return { locations: existingLocations ?? [] }

  // A client's primary service address is also its sole service centre until
  // the client has explicitly configured one or more centres.
  const { data: client, error: clientError } = await db
    .from('clients')
    .select('address')
    .eq('tenant_id', tenantId)
    .eq('id', clientId)
    .maybeSingle()
  if (clientError) throw new Error(clientError.message)
  const address = typeof client?.address === 'string' ? client.address.trim() : ''
  if (!address) return { locations: [] }

  const { data: inserted, error: insertError } = await db
    .from('service_locations')
    .insert({
      tenant_id: tenantId,
      client_id: clientId,
      name: 'Centro principal',
      kind: 'service',
      address,
    })
    .select('id,name,address,timezone')
    .single()
  if (!insertError && inserted) return { locations: [inserted] }

  // A concurrent visit may have created the centre while this lookup ran.
  const { data: locations, error: retryError } = await db
    .from('service_locations')
    .select('id,name,address,timezone')
    .eq('tenant_id', tenantId)
    .eq('client_id', clientId)
    .eq('active', true)
    .in('kind', ['service', 'both'])
    .order('name')
  if (retryError) throw new Error(retryError.message)
  if (locations?.length) return { locations }
  throw new Error(insertError?.message ?? 'No se pudo crear el centro principal del cliente.')
}

export type WorkMemberOption = { id: string; label: string }

export async function loadWorkMemberOptions(tenantId: string): Promise<WorkMemberOption[]> {
  const { data, error } = await createBrowserSupabaseClient()
    .from('memberships')
    .select('user_id,profiles(email,full_name)')
    .eq('tenant_id', tenantId)
    .order('created_at')
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
    return {
      id: row.user_id as string,
      label: profile?.full_name || profile?.email || String(row.user_id),
    }
  })
}

export async function updateWorkOrderPlan(input: {
  tenantId: string
  workOrder: WorkOrder
  responsibleUserId: string | null
  workTeamId: string | null
  plannedStartAt: string | null
  plannedEndAt: string | null
  plannedAllDay?: boolean
  description: string
  operationId: string
}): Promise<void> {
  const { error } = await createBrowserSupabaseClient().rpc('plan_work_order_v2', {
    p_tenant_id: input.tenantId,
    p_work_order_id: input.workOrder.id,
    p_expected_updated_at: input.workOrder.updated_at,
    p_responsible_user_id: input.responsibleUserId,
    p_work_team_id: input.workTeamId,
    p_planned_start_at: input.plannedStartAt,
    p_planned_end_at: input.plannedEndAt,
    p_planned_all_day: input.plannedAllDay ?? false,
    p_description: input.description.trim(),
    p_operation_id: input.operationId,
  })
  if (error) throw new Error(error.message)
}

export function listAllDayWorkPlans(tenantId: string, from: string, to: string) {
  return listCalendarWorkPlans(tenantId, from, to, true)
}

export function listTimedWorkPlans(tenantId: string, from: string, to: string) {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
    !Number.isInteger(days) ||
    days < 0 ||
    days > 41
  )
    throw new Error('Selecciona un periodo de calendario válido.')
  return listCalendarWorkPlans(tenantId, from, to, false)
}

async function listCalendarWorkPlans(tenantId: string, from: string, to: string, allDay: boolean) {
  // All-day points are civil dates encoded at UTC midnight. Timed plans are instants;
  // include boundary days, then clip to the exact visible Madrid-local range in the calendar.
  const fromInstant = (allDay ? from : moveDays(from, -1)) + 'T00:00:00.000Z'
  const toInstant = (allDay ? to : moveDays(to, 2)) + 'T00:00:00.000Z'
  const db = createBrowserSupabaseClient()
  const plans: Pick<
    WorkOrder,
    | 'id'
    | 'title'
    | 'planned_start_at'
    | 'planned_end_at'
    | 'planned_all_day'
    | 'work_team_id'
    | 'responsible_user_id'
    | 'client_id'
  >[] = []
  const pageSize = 100
  for (let offset = 0; ; offset += pageSize) {
    const query = db
      .from('work_orders')
      .select(
        'id,title,planned_start_at,planned_end_at,planned_all_day,work_team_id,responsible_user_id,client_id',
      )
      .eq('tenant_id', tenantId)
      .eq('planned_all_day', allDay)
      .not('status', 'in', '(canceled,completed)')
    const { data, error } = await (
      allDay ? query.lte('planned_start_at', toInstant) : query.lt('planned_start_at', toInstant)
    )
      .or(
        `planned_end_at.gte.${fromInstant},and(planned_end_at.is.null,planned_start_at.gte.${fromInstant})`,
      )
      .order('planned_start_at')
      .order('id')
      .range(offset, offset + pageSize - 1)
    if (error) throw new Error(error.message)
    plans.push(...data)
    if (data.length < pageSize) return plans
  }
}

export async function setWorkOrderServiceLocation(input: {
  tenantId: string
  workOrder: WorkOrder
  locationId: string
  operationId: string
}): Promise<string> {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'set_work_order_service_location',
    {
      p_tenant_id: input.tenantId,
      p_work_order_id: input.workOrder.id,
      p_expected_updated_at: input.workOrder.updated_at,
      p_location_id: input.locationId,
      p_operation_id: input.operationId,
    },
  )
  if (error || typeof data !== 'string')
    throw new Error(error?.message ?? 'No se pudo guardar el centro de servicio.')
  return data
}

export async function convertAcceptedEstimate(
  tenantId: string,
  estimateId: string,
  operationId: string,
): Promise<string> {
  const { data, error, status } = await createBrowserSupabaseClient().rpc(
    'convert_accepted_estimate_to_work',
    {
      p_tenant_id: tenantId,
      p_estimate_id: estimateId,
      p_operation_id: operationId,
    },
  )
  if (error || typeof data !== 'string') {
    if (status === 401)
      throw new Error('Tu sesión ha caducado. Vuelve a entrar y abre el presupuesto.')
    if (error?.code === '42501')
      throw new Error('No tienes permiso para preparar trabajos. Pídeselo a un administrador.')
    if (error?.code === 'P0402')
      throw new Error('Tu empresa no puede crear trabajos. Revisa el estado de la suscripción.')
    if (error?.code === 'P0002')
      throw new Error('El presupuesto ya no está disponible. Vuelve a la lista de presupuestos.')
    if (error?.code === 'P0409')
      throw new Error(
        'Recarga el presupuesto y comprueba si le corresponde un trabajo o un contrato.',
      )
    throw new Error(
      'Vuelve a pulsar «Planear trabajo». Si el trabajo ya existe, se abrirá sin duplicarlo.',
    )
  }
  return data
}

export async function transitionWorkOrder(
  tenantId: string,
  workOrder: WorkOrder,
  nextStatus: WorkOrderStatus,
  operationId: string,
): Promise<void> {
  const { error } = await createBrowserSupabaseClient().rpc('transition_work_order', {
    p_tenant_id: tenantId,
    p_work_order_id: workOrder.id,
    p_expected_updated_at: workOrder.updated_at,
    p_next_status: nextStatus,
    p_operation_id: operationId,
  })
  if (error) throw new Error(error.message)
}
