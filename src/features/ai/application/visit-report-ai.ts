import { useQuery } from '@tanstack/react-query'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { aiDocument, requestSuggestion } from '../infrastructure/ai-api'
import { prepareChatImage } from './prepare-chat-attachment'

export function useAiVisitReportAccess(
  tenantId: string,
  visitId: string,
  userId: string,
  enabled: boolean,
  requireFresh = false,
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
    refetchOnMount: requireFresh ? 'always' : true,
    staleTime: requireFresh ? 0 : 30_000,
  })
}

export async function requestVisitReportSuggestion(
  tenantId: string,
  visitId: string,
  note: string,
  signal: AbortSignal,
  photos: readonly File[] = [],
) {
  const images = await Promise.all(
    photos.map(async (photo) => {
      const prepared = await prepareChatImage(photo)
      const { data } = await aiDocument(prepared)
      return { data, mimeType: 'image/jpeg' as const }
    }),
  )
  signal.throwIfAborted()
  return requestSuggestion(tenantId, { task: 'visit-report', visitId, note, images }, signal)
}
