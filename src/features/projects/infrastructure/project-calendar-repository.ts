import { moveDays } from '@/shared/lib/date-range'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import type { ProjectCalendarVisit, ProjectPlanningScope } from '../domain/project-planning'

const pageSize = 250

/** Scope is applied before pagination, under the existing service_visits RLS policy. */
export async function listProjectCalendarVisits(
  tenantId: string,
  scope: ProjectPlanningScope,
  from: string,
  to: string,
  signal: AbortSignal,
): Promise<ProjectCalendarVisit[]> {
  const db = createBrowserSupabaseClient()
  const scopeColumn = scope.kind === 'work' ? 'work_order_id' : 'contract_id'
  // Wider UTC bounds cover local date boundaries, including overnight services.
  const after = moveDays(from, -1) + 'T00:00:00Z'
  const before = moveDays(to, 2) + 'T00:00:00Z'
  const visits: ProjectCalendarVisit[] = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db
      .from('service_visits')
      .select(
        'id,title,status,scheduled_start_at,scheduled_end_at,service_locations(name,timezone)',
      )
      .eq('tenant_id', tenantId)
      .eq(scopeColumn, scope.id)
      .lt('scheduled_start_at', before)
      .gt('scheduled_end_at', after)
      .order('scheduled_start_at')
      .order('id')
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal)
    if (error) throw new Error(error.message)
    for (const row of data ?? []) {
      const location = Array.isArray(row.service_locations)
        ? row.service_locations[0]
        : row.service_locations
      visits.push({
        id: row.id,
        title: row.title,
        startAt: row.scheduled_start_at,
        endAt: row.scheduled_end_at,
        timezone: location?.timezone ?? 'Europe/Madrid',
        location: location?.name ?? null,
        status: row.status as ProjectCalendarVisit['status'],
      })
    }
    if ((data?.length ?? 0) < pageSize) return visits
  }
}
