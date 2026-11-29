import { queryOptions } from '@tanstack/react-query'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { platformPageSize } from '../domain/platform-navigation'

export type OpenIncident = {
  id: string
  tenant_id: string | null
  company_name: string | null
  area: string
  http_status: number
  reason: string
  upstream_status: number | null
  last_reference: string
  occurrences: number
  first_seen_at: string
  last_seen_at: string
}

export const platformIncidentsKey = (userId: string) => ['platform-open-incidents', userId]

export const platformIncidentsQuery = (
  userId: string,
  company: string | undefined,
  platformOnly: boolean,
  page: number,
) =>
  queryOptions({
    queryKey: [...platformIncidentsKey(userId), company ?? null, platformOnly, page],
    refetchInterval: 30_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await createBrowserSupabaseClient()
        .rpc('superadmin_open_incidents', {
          p_company: company ?? null,
          p_platform_only: platformOnly,
          p_offset: (page - 1) * platformPageSize,
        })
        .abortSignal(signal)
      if (error || !Array.isArray(data?.rows))
        throw new Error('No se pudieron cargar las incidencias.')
      const rows = data.rows as OpenIncident[]
      return {
        rows: rows.slice(0, platformPageSize),
        hasMore: rows.length > platformPageSize,
        atCapacity: data.at_capacity === true,
      }
    },
  })

export async function resolveOpenIncident(incident: OpenIncident) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'superadmin_resolve_open_incident',
    {
      p_id: incident.id,
      p_occurrences: incident.occurrences,
    },
  )
  if (error || typeof data !== 'boolean') throw new Error('No se pudo marcar como resuelta.')
  return data
}
