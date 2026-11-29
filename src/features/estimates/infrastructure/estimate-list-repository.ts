import { normalizeSearchText } from '@/shared/domain/fuzzy-search'
import type { Estimate, EstimateStatus } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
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

function filteredQuery(tenantId: string, filters: EstimateCountFilters) {
  let query = createBrowserSupabaseClient()
    .from('estimates')
    .select('id,clients(name)', { count: 'exact' })
    .eq('tenant_id', tenantId)

  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status)
  if (filters.purpose === 'contract') query = query.eq('conversion_destination', 'contract')
  if (filters.purpose === 'work') query = query.eq('conversion_destination', 'work')
  if (filters.followUp && filters.followUp !== 'todos') {
    query = query.eq('status', 'sent')
    if (filters.followUp === 'fecha-pasada' && filters.today)
      query = query.lt('valid_until', filters.today)
  }
  const search = filters.query?.trim()
  if (search) {
    const pattern = escapePostgrestText(search)
    const term = normalizeSearchText(search)
    const matchingStatuses = Object.entries(statusLabels)
      .filter(([, label]) => normalizeSearchText(label).includes(term))
      .map(([status]) => `status.eq.${status}`)
    query = query.or(
      [
        `number.ilike."%${pattern}%"`,
        `title.ilike."%${pattern}%"`,
        `clients.name.ilike."%${pattern}%"`,
        ...matchingStatuses,
      ].join(','),
    )
  }
  return query
}

export async function countEstimates(tenantId: string, filters: EstimateCountFilters) {
  const { count, error } = await filteredQuery(tenantId, filters).range(0, 0)
  if (error) throw new Error(error.message)
  return count ?? 0
}

export async function listEstimates(tenantId: string, filters: EstimateListFilters) {
  let query = createBrowserSupabaseClient()
    .from('estimates')
    .select('*,estimate_lines(*),estimate_milestones(*),clients(name)', { count: 'exact' })
    .eq('tenant_id', tenantId)
  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status)
  if (filters.purpose === 'contract') query = query.eq('conversion_destination', 'contract')
  if (filters.purpose === 'work') query = query.eq('conversion_destination', 'work')
  if (filters.followUp && filters.followUp !== 'todos') {
    query = query.eq('status', 'sent')
    if (filters.followUp === 'fecha-pasada' && filters.today)
      query = query.lt('valid_until', filters.today)
  }
  const search = filters.query?.trim()
  if (search) {
    const pattern = escapePostgrestText(search)
    const term = normalizeSearchText(search)
    const matchingStatuses = Object.entries(statusLabels)
      .filter(([, label]) => normalizeSearchText(label).includes(term))
      .map(([status]) => `status.eq.${status}`)
    query = query.or(
      [
        `number.ilike."%${pattern}%"`,
        `title.ilike."%${pattern}%"`,
        `clients.name.ilike."%${pattern}%"`,
        ...matchingStatuses,
      ].join(','),
    )
  }
  query =
    filters.followUp && filters.followUp !== 'todos'
      ? query
          .order('valid_until', { ascending: true, nullsFirst: false })
          .order('id', { ascending: true })
      : query.order('created_at', { ascending: false }).order('id', { ascending: false })
  const { data, count, error } = await query.range(
    filters.page * filters.pageSize,
    (filters.page + 1) * filters.pageSize - 1,
  )
  if (error) throw new Error(error.message)
  return {
    items: (data ?? []).map((row) => estimateFromRow(row as EstimateRow)) as Estimate[],
    count: count ?? 0,
    pageSize: filters.pageSize,
  }
}

function escapePostgrestText(value: string): string {
  return value.replace(/[\\"%_]/g, (character) => `\\${character}`)
}
