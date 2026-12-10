import { estimateTotalCents } from '@/shared/domain/estimate'
import { normalizeSearchText } from '@/shared/domain/fuzzy-search'
import type { Estimate, EstimateStatus } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'
import { containsSearchPattern } from '@/shared/lib/supabase/search-pattern'
import { estimateFromRow, type EstimateRow } from '@/shared/store/supabase-mappers'
import { statusLabels } from '@/shared/ui/status-badge'

export type EstimateListFilters = {
  page: number
  pageSize: number
  status?: EstimateStatus | 'all'
  purpose?: 'work' | 'contract' | 'all'
  followUp?: 'todos' | 'sin-respuesta' | 'fecha-pasada'
  query?: string
  today?: string
}

export type EstimateCountFilters = Omit<EstimateListFilters, 'page' | 'pageSize'>

function filteredQuery(tenantId: string, filters: EstimateCountFilters, projection: string) {
  const search = filters.query?.trim()
  const select = search ? projection + ',client_match:clients()' : projection
  let query = createBrowserSupabaseClient()
    .from('estimates')
    .select(select, { count: 'exact' })
    .eq('tenant_id', tenantId)

  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status)
  if (filters.purpose === 'contract') query = query.eq('conversion_destination', 'contract')
  if (filters.purpose === 'work') query = query.eq('conversion_destination', 'work')
  if (filters.followUp && filters.followUp !== 'todos') {
    query = query.eq('status', 'sent')
    if (filters.followUp === 'fecha-pasada' && filters.today)
      query = query.lt('valid_until', filters.today)
  }
  if (search) {
    const { sqlPattern, logicPattern } = containsSearchPattern(search)
    const term = normalizeSearchText(search)
    const matchingStatuses = Object.entries(statusLabels)
      .filter(([, label]) => term.length > 0 && normalizeSearchText(label).includes(term))
      .map(([status]) => `status.eq.${status}`)
    query = query
      .ilike('client_match.name', sqlPattern)
      .or(
        [
          `number.ilike.${logicPattern}`,
          `title.ilike.${logicPattern}`,
          'client_match.not.is.null',
          ...matchingStatuses,
        ].join(','),
      )
  }
  return query
}

export async function countEstimates(tenantId: string, filters: EstimateCountFilters) {
  const { count, error } = await filteredQuery(tenantId, filters, 'id').range(0, 0)
  if (error) throw new Error(error.message)
  return count ?? 0
}

export async function listEstimates(tenantId: string, filters: EstimateListFilters) {
  const filtered = filteredQuery(
    tenantId,
    filters,
    '*,estimate_lines(*),estimate_milestones(*),clients(name)',
  )
  const query =
    filters.followUp && filters.followUp !== 'todos'
      ? filtered
          .order('valid_until', { ascending: true, nullsFirst: false })
          .order('id', { ascending: true })
      : filtered.order('created_at', { ascending: false }).order('id', { ascending: false })
  const { data, count, error } = await query.range(
    filters.page * filters.pageSize,
    (filters.page + 1) * filters.pageSize - 1,
  )
  if (error) throw new Error(error.message)
  return {
    items: ((data ?? []) as unknown as EstimateRow[]).map(estimateFromRow) as Estimate[],
    count: count ?? 0,
    pageSize: filters.pageSize,
  }
}

/** Sum of the estimate totals over the filtered set (all pages, not just the visible one). */
export async function loadFilteredEstimateTotal(tenantId: string, filters: EstimateCountFilters) {
  const rows = await fetchAllPages<unknown>(
    (from, to) =>
      filteredQuery(tenantId, filters, '*,estimate_lines(*),estimate_milestones(*),clients(name)')
        .order('id', { ascending: true })
        .range(from, to),
    'No se pudo calcular el total de los presupuestos filtrados.',
    { continueUntilEmpty: true },
  )
  return ((rows as unknown as EstimateRow[]).map(estimateFromRow) as Estimate[]).reduce(
    (sum, estimate) => sum + estimateTotalCents(estimate),
    0,
  )
}
