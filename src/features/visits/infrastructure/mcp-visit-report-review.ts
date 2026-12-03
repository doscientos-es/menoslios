import { z } from 'zod'

import { mcpOrigin } from '@/shared/domain/mcp-consent'
import { mcpVisitReportReviewPath } from '@/shared/domain/mcp-visit-report'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { visitReportSuggestionSchema } from '../../ai/domain/visit-report-suggestion'

const reviewSchema = z.object({
  visitId: z.string().uuid(),
  suggestion: visitReportSuggestionSchema,
})

const openVisitSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  status: z.enum(['scheduled', 'in_progress']),
  updated_at: z.string(),
  scheduled_start_at: z.string(),
})

export async function loadMcpVisitReportReview(
  reviewId: string,
  companyId: string,
  userId: string,
  signal: AbortSignal,
) {
  const supabase = createBrowserSupabaseClient()
  const { data } = await supabase.auth.getSession()
  if (!data.session?.access_token || data.session.user.id !== userId) return null
  const response = await fetch(new URL(mcpVisitReportReviewPath, mcpOrigin), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.session.access_token}`,
    },
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    body: JSON.stringify({ reviewId, companyId }),
  })
  if (response.status === 401 || response.status === 404) return null
  if (!response.ok) throw new Error('No se pudo consultar la propuesta.')

  const { visitId, suggestion } = reviewSchema.parse(await response.json())
  const result = await supabase
    .from('service_visits')
    .select('id,title,status,updated_at,scheduled_start_at,service_locations(timezone)')
    .eq('tenant_id', companyId)
    .eq('id', visitId)
    .abortSignal(signal)
    .maybeSingle()
  if (result.error) throw new Error('No se pudo consultar la visita.')
  const visit = openVisitSchema.safeParse(result.data)
  if (!visit.success) return null
  const locations = result.data?.service_locations
  const location = Array.isArray(locations) ? locations[0] : locations
  return {
    visit: { ...visit.data, timezone: location?.timezone ?? 'Europe/Madrid' },
    suggestion,
  }
}
