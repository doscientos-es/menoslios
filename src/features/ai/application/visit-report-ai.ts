import { useQuery } from '@tanstack/react-query'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { requestSuggestion } from '../infrastructure/ai-api'

export function useAiVisitReportAccess(
  tenantId: string,
  visitId: string,
  userId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['ai-visit-report-access', tenantId, visitId, userId],
    queryFn: async () => {
      const { data, error } = await createBrowserSupabaseClient().rpc('ai_my_visit_report_access', {
        p_tenant: tenantId,
        p_visit: visitId,
      })
      if (error) throw new Error('No se pudo comprobar el acceso a IA para este parte.')
      return data === true
    },
    enabled,
    retry: false,
    staleTime: 30_000,
  })
}

export function requestVisitReportSuggestion(
  tenantId: string,
  visitId: string,
  note: string,
  signal: AbortSignal,
) {
  return requestSuggestion(tenantId, { task: 'visit-report', visitId, note }, signal)
}
