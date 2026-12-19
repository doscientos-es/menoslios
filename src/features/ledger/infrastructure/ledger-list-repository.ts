import type { LedgerEntry, LedgerKind } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'
import { ledgerFromRow } from '@/shared/store/supabase-mappers'

export type LedgerListFilters = {
  page: number
  pageSize: number
  month: string
  kind: LedgerKind | 'all'
  query: string
  fromDate?: string
  toDate?: string
  category?: string
  counterparty?: string
  projectId?: string
}

function filteredQuery(
  tenantId: string,
  filters: Omit<LedgerListFilters, 'page' | 'pageSize'>,
  withCount = false,
) {
  const table = createBrowserSupabaseClient().from('ledger_entries')
  let query = withCount ? table.select('*', { count: 'exact' }) : table.select('*')
  query = query.eq('tenant_id', tenantId)

  if (filters.kind !== 'all') query = query.eq('kind', filters.kind)
  if (filters.fromDate) query = query.gte('entry_date', filters.fromDate)
  if (filters.toDate) query = query.lte('entry_date', filters.toDate)
  if (filters.category) query = query.eq('category', filters.category)
  if (filters.counterparty) query = query.eq('counterparty_name', filters.counterparty)
  if (filters.projectId) query = query.eq('estimate_id', filters.projectId)
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month)) {
    const year = Number(filters.month.slice(0, 4))
    const month = Number(filters.month.slice(5, 7))
    const start = `${filters.month}-01`
    const end = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
    query = query.gte('entry_date', start).lt('entry_date', end)
  }
  const search = filters.query.trim()
  if (search) {
    const pattern = escapePostgrestText(search)
    const dateFilter = dateSearchFilter(search)
    query = query.or(
      ['concept', 'category', 'kind', 'counterparty_name', 'counterparty_tax_id', 'document_number']
        .map((column) => `${column}.ilike."%${pattern}%"`)
        .concat(dateFilter ? [dateFilter] : [])
        .join(','),
    )
  }
  return query
}

function orderedQuery(
  tenantId: string,
  filters: Omit<LedgerListFilters, 'page' | 'pageSize'>,
  withCount = false,
) {
  return filteredQuery(tenantId, filters, withCount)
    .order('entry_date', { ascending: false })
    .order('id', { ascending: false })
}

function mapEntry(row: Record<string, unknown>): LedgerEntry {
  return ledgerFromRow(row as Record<string, unknown> & { id: string })
}

export async function listLedgerEntries(tenantId: string, filters: LedgerListFilters) {
  const { data, count, error } = await orderedQuery(tenantId, filters, true).range(
    filters.page * filters.pageSize,
    (filters.page + 1) * filters.pageSize - 1,
  )
  if (error) throw new Error(error.message)
  return { items: ((data ?? []) as Record<string, unknown>[]).map(mapEntry), count: count ?? 0 }
}

export async function listLedgerEntriesForExport(
  tenantId: string,
  filters: Omit<LedgerListFilters, 'page' | 'pageSize'>,
) {
  const rows = await fetchAllPages<Record<string, unknown>>(
    (from, to) => orderedQuery(tenantId, filters).range(from, to),
    'No se pudieron cargar los apuntes para exportar.',
    { continueUntilEmpty: true },
  )
  return rows.map(mapEntry)
}

function escapePostgrestText(value: string): string {
  return value.replace(/[\\"%_]/g, (character) => `\\${character}`)
}

function dateSearchFilter(value: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `entry_date.eq.${value}`
  if (/^\d{4}-\d{2}$/.test(value)) {
    const year = Number(value.slice(0, 4))
    const month = Number(value.slice(5, 7))
    if (month < 1 || month > 12) return undefined
    const end = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
    return `and(entry_date.gte.${value}-01,entry_date.lt.${end})`
  }
  if (/^\d{4}$/.test(value)) {
    const year = Number(value)
    return `and(entry_date.gte.${value}-01-01,entry_date.lt.${year + 1}-01-01)`
  }
  return undefined
}

export async function getLedgerExpense(tenantId: string, id: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('ledger_entries')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('kind', 'expense')
    .eq('id', id)
    .single()
  if (error || !data) throw new Error('No se pudo consultar el gasto.')
  return mapEntry(data)
}

export async function getRecordedExpensePaymentDate(tenantId: string, ledgerEntryId: string) {
  const { data, error } = await createBrowserSupabaseClient()
    .from('scheduled_payments')
    .select('paid_on')
    .eq('tenant_id', tenantId)
    .eq('ledger_entry_id', ledgerEntryId)
    .eq('status', 'paid')
    .maybeSingle()
  if (error) throw new Error('No se pudo consultar la fecha de pago.')
  return typeof data?.paid_on === 'string' ? data.paid_on : null
}
