import { queryOptions } from '@tanstack/react-query'

import { estimateDraftProposalSchema } from '@/features/ai'
import { mcpEstimateReviewPath, mcpOrigin } from '@/shared/domain/mcp-consent'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export const mcpEstimateReviewQuery = (
  reviewId: string,
  companyId: string,
  userId: string | undefined,
) =>
  queryOptions({
    queryKey: ['mcp-estimate-review', reviewId, companyId, userId],
    enabled: Boolean(userId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data } = await createBrowserSupabaseClient().auth.getSession()
      if (!data.session?.access_token || data.session.user.id !== userId) return null
      const response = await fetch(new URL(mcpEstimateReviewPath, mcpOrigin), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
        },
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({ reviewId, companyId }),
      })
      if (response.status === 401 || response.status === 404) return null
      if (!response.ok) throw new Error('No se pudo cargar la propuesta.')
      return estimateDraftProposalSchema.parse(await response.json())
    },
  })
