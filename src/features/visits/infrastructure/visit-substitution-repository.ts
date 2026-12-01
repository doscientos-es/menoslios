import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'

import type { SubstitutionSlot } from '../domain/visit-substitution'

/** Fetches the proposed slot's nearby assignments and the original row for stale-data checks. */
export async function listSubstitutionSlots(
  tenantId: string,
  targetVisitId: string | null,
  startAt: string,
  endAt: string,
): Promise<SubstitutionSlot[]> {
  const start = Date.parse(startAt)
  const end = Date.parse(endAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    throw new Error('No se pudieron comprobar los solapes de las visitas.')

  const windowStart = new Date(start - 4 * 60 * 60_000).toISOString()
  const windowEnd = new Date(end + 4 * 60 * 60_000).toISOString()
  // Visits cannot exceed 12 hours; bind both sides of the indexed start range.
  const firstPossibleStart = new Date(Date.parse(windowStart) - 12 * 60 * 60_000).toISOString()
  const client = createBrowserSupabaseClient()
  const select =
    'id,title,status,scheduled_start_at,scheduled_end_at,assigned_user_id,work_team_id,updated_at,work_order_id,work_orders(work_team_id),service_locations(name,address)'
  const nearbyRequest = fetchAllPages<SubstitutionSlot>(
    (from, to) =>
      client
        .from('service_visits')
        .select(select)
        .eq('tenant_id', tenantId)
        .in('status', ['scheduled', 'in_progress'])
        .lt('scheduled_start_at', windowEnd)
        .gte('scheduled_start_at', firstPossibleStart)
        .gt('scheduled_end_at', windowStart)
        .order('scheduled_start_at')
        .range(from, to),
    'No se pudieron comprobar los solapes de las visitas.',
  )
  const targetRequest = targetVisitId
    ? client
        .from('service_visits')
        .select(select)
        .eq('tenant_id', tenantId)
        .eq('id', targetVisitId)
        .maybeSingle()
    : Promise.resolve(null)
  const [nearby, targetResult] = await Promise.all([nearbyRequest, targetRequest])
  if (targetResult?.error) throw new Error('No se pudieron comprobar los solapes de las visitas.')
  const rows = new Map(nearby.map((slot) => [slot.id, slot]))
  const target = targetResult?.data as SubstitutionSlot | null | undefined
  if (target) rows.set(target.id, target)
  return [...rows.values()]
}
