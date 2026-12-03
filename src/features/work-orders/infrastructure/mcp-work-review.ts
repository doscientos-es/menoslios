import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { mcpOrigin, mcpWorkReviewPath } from '@/shared/domain/mcp-consent'
import { stagedWorkReviewSchema, type StagedWorkReview } from '@/shared/domain/mcp-work-review'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export const mcpWorkReviewQuery = (reviewId: string, companyId: string, userId?: string) =>
  queryOptions({
    queryKey: ['mcp-work-review', reviewId, companyId, userId],
    enabled: Boolean(userId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data } = await createBrowserSupabaseClient().auth.getSession()
      if (!data.session?.access_token || data.session.user.id !== userId) return null
      const response = await fetch(new URL(mcpWorkReviewPath, mcpOrigin), {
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
      return stagedWorkReviewSchema.parse(await response.json())
    },
  })

export async function createReviewedWork(input: {
  tenantId: string
  reviewId: string
  clientId: string
  title: string
  kind: StagedWorkReview['kind']
  locationId: string | null
  summary: string
}) {
  const { data, error } = await createBrowserSupabaseClient().rpc('create_manual_work_order', {
    p_tenant_id: input.tenantId,
    p_client_id: input.clientId,
    p_title: input.title,
    p_kind: input.kind,
    p_location_id: input.locationId,
    p_asset_id: null,
    p_description: input.summary,
    p_operation_id: input.reviewId,
  })
  const result = z.string().uuid().safeParse(data)
  if (error || !result.success) {
    if (error?.code === 'P0409' || error?.code === 'P0002')
      throw new Error('El cliente o el centro ya no está disponible. Revisa la selección.')
    if (error?.code === '42501' || error?.code === 'P0402')
      throw new Error('Tu cuenta o empresa no tiene permiso para crear el trabajo.')
    if (error?.code === '23505')
      throw new Error('Ya se usó esta propuesta con otros datos. Revisa la lista de trabajos.')
    throw new Error(
      'No se pudo confirmar. Reintenta con los mismos datos para no duplicar el trabajo.',
    )
  }
  return result.data
}
