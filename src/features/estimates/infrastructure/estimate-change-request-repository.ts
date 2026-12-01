import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export type EstimateChangeRequest = {
  id: string
  estimate_id: string
  requester_name: string
  message: string
  created_at: string
}

export async function listPendingEstimateChangeRequests(tenantId: string, estimateId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('estimate_change_requests')
    .select('id,estimate_id,requester_name,message,created_at')
    .eq('tenant_id', tenantId)
    .eq('estimate_id', estimateId)
    .is('reviewed_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw new Error('No se pudo cargar la solicitud de cambios.')
  return (data ?? []) as EstimateChangeRequest[]
}

export async function resolveEstimateChangeRequest(tenantId: string, requestId: string) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'resolve_estimate_change_request',
    { p_tenant_id: tenantId, p_request_id: requestId },
  )
  if (error || data !== true)
    throw new Error(error?.message ?? 'No se pudo marcar la solicitud como revisada.')
}
