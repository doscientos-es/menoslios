import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export type VisitChecklistItem = { id: string; label: string; done: boolean; note?: string }
export type VisitReportData = {
  notes: string
  checklist: VisitChecklistItem[]
  recommendations?: string
  next_actions?: string
}
export type VisitReport = {
  visit_id: string
  tenant_id: string
  data: VisitReportData
  revision: number
  updated_at: string
  updated_by: string
}

export type ClosedVisitReport = {
  id: string
  version: number
  closed_at: string
  snapshot: {
    company: { name: string }
    client: { name: string }
    location: { name: string; address: string } | null
    asset: { name: string } | null
    visit: {
      title: string
      scheduled_start_at?: string | null
      scheduled_end_at?: string | null
      actual_start_at: string | null
      actual_end_at: string | null
    }
    report: { revision: number; data: VisitReportData }
    tasks: { id: string; title: string; status: string; phase: string }[]
    measurements: {
      id: string
      label: string
      value: number
      unit: string
      assessment: string
      measured_at: string
    }[]
    activities: {
      id: string
      kind: string
      description: string
      quantity: number
      unit: string
      occurred_at: string
    }[]
    incidents: {
      id: string
      title: string
      status: string
      diagnosis: string
      resolution: string
    }[]
  }
}

export async function loadClosedVisitReport(tenantId: string, visitId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('service_visit_report_versions')
    .select('id,version,closed_at,snapshot')
    .eq('tenant_id', tenantId)
    .eq('visit_id', visitId)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as ClosedVisitReport | null) ?? null
}

export async function loadClosedVisitReportVersion(
  tenantId: string,
  visitId: string,
  versionId: string,
) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('service_visit_report_versions')
    .select('id,version,closed_at,snapshot')
    .eq('tenant_id', tenantId)
    .eq('visit_id', visitId)
    .eq('id', versionId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as ClosedVisitReport | null) ?? null
}

export async function loadVisitReport(tenantId: string, visitId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('service_visit_reports')
    .select('visit_id,tenant_id,data,revision,updated_at,updated_by')
    .eq('tenant_id', tenantId)
    .eq('visit_id', visitId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as VisitReport | null) ?? null
}

export async function requireVisitReportActor(userId: string) {
  const { data, error } = await createBrowserSupabaseClient().auth.getSession()
  if (error || data.session?.user.id !== userId) {
    throw new Error('Ha cambiado la sesión. Vuelve a abrir la jornada antes de enviar.')
  }
}

export async function loadVisitReportReceipt(input: {
  tenantId: string
  visitId: string
  userId: string
  operationId: string
}) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('service_visit_report_writes')
    .select('revision,expected_revision,data')
    .eq('tenant_id', input.tenantId)
    .eq('visit_id', input.visitId)
    .eq('actor_id', input.userId)
    .eq('operation_id', input.operationId)
    .maybeSingle()
  if (error) throw new Error('No se pudo comprobar el acuse de recibo del parte.')
  return (
    (data as { revision: number; expected_revision: number; data: VisitReportData } | null) ?? null
  )
}

export async function saveVisitReport(input: {
  tenantId: string
  visitId: string
  expectedRevision: number
  data: VisitReportData
  operationId: string
}) {
  const { data, error } = await createBrowserSupabaseClient().rpc('save_service_visit_report', {
    p_tenant_id: input.tenantId,
    p_visit_id: input.visitId,
    p_expected_revision: input.expectedRevision,
    p_data: input.data,
    p_operation_id: input.operationId,
  })
  if (error) throw new Error(error.message, { cause: error.code })
  const revision = Number(data)
  if (!Number.isSafeInteger(revision) || revision < 1)
    throw new Error('La respuesta no confirma que se haya recibido el parte.')
  return revision
}
