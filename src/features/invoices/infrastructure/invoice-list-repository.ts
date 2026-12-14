import type { Invoice, InvoiceStatus } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'
import { containsSearchPattern } from '@/shared/lib/supabase/search-pattern'
import { invoiceFromRow } from '@/shared/store/supabase-mappers'

import type { IssuePeriod } from '../domain/invoice-issue-period'

export type InvoiceListFilters = {
  page: number
  pageSize: number
  collection: 'todas' | 'pendientes' | 'vencidas'
  status: InvoiceStatus | 'all'
  clientId: string
  query: string
  today: string
  issuePeriod?: IssuePeriod
}

export type InvoiceSelectionFilters = Omit<InvoiceListFilters, 'page' | 'pageSize'>

export type InvoiceListItem = Invoice & { clientName: string; estimateNumber: string }

function filteredQuery(
  tenantId: string,
  filters: InvoiceSelectionFilters,
  projection = '*,clients(name),estimates(number)',
  withCount = false,
) {
  const search = filters.query.trim()
  // Keep presentation embeds independent of the two left-join search embeds.
  const select = search
    ? projection + ',client_match:clients(),estimate_match:estimates()'
    : projection
  let query = createBrowserSupabaseClient()
    .from('invoices')
    .select(select, withCount ? { count: 'exact' } : undefined)
    .eq('tenant_id', tenantId)

  // `status` only stores the document state; settlement is derived in the database so that
  // every surface (list, count, CSV, totals) filters on the same projection.
  if (filters.collection !== 'todas') query = query.gt('outstanding_cents', 0)
  if (filters.collection === 'vencidas') query = query.lt('due_date', filters.today)
  if (filters.status !== 'all') query = query.eq('settlement_status', filters.status)
  if (filters.clientId !== 'all') query = query.eq('client_id', filters.clientId)
  if (filters.issuePeriod?.desde) query = query.gte('issued_at', filters.issuePeriod.desde)
  if (filters.issuePeriod?.hasta) query = query.lte('issued_at', filters.issuePeriod.hasta)
  if (search) {
    const { sqlPattern, logicPattern } = containsSearchPattern(search)
    query = query
      .ilike('client_match.name', sqlPattern)
      .ilike('estimate_match.number', sqlPattern)
      .or(
        `number.ilike.${logicPattern},concept.ilike.${logicPattern},client_match.not.is.null,estimate_match.not.is.null`,
      )
  }
  return query
}

function orderedQuery(tenantId: string, filters: InvoiceSelectionFilters, withCount = false) {
  return filteredQuery(tenantId, filters, undefined, withCount)
    .order(filters.collection === 'todas' ? 'issued_at' : 'due_date', {
      ascending: filters.collection !== 'todas',
    })
    .order('id', { ascending: false })
}

function mapInvoice(row: Record<string, unknown>): InvoiceListItem {
  const client = relation(row.clients)
  const estimate = relation(row.estimates)
  return {
    ...invoiceFromRow(row),
    clientName: typeof client.name === 'string' ? client.name : '',
    estimateNumber: typeof estimate.number === 'string' ? estimate.number : '',
  }
}

function relation(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return (value[0] ?? {}) as Record<string, unknown>
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

export async function listInvoices(
  tenantId: string,
  filters: InvoiceListFilters,
): Promise<{ items: InvoiceListItem[]; count: number; pageSize: number }> {
  const { data, count, error } = await orderedQuery(tenantId, filters, true).range(
    filters.page * filters.pageSize,
    (filters.page + 1) * filters.pageSize - 1,
  )
  if (error) throw new Error(error.message)
  return {
    items: ((data ?? []) as unknown as Record<string, unknown>[]).map(mapInvoice),
    count: count ?? 0,
    pageSize: filters.pageSize,
  }
}

export async function countInvoices(
  tenantId: string,
  filters: InvoiceSelectionFilters,
): Promise<number> {
  const { count, error } = await filteredQuery(tenantId, filters, 'id', true).range(0, 0)
  if (error) throw new Error(error.message)
  return count ?? 0
}

export async function listInvoicesForExport(
  tenantId: string,
  filters: InvoiceSelectionFilters,
): Promise<InvoiceListItem[]> {
  try {
    const rows = await fetchAllPages<Record<string, unknown>>(
      (from, to) => orderedQuery(tenantId, filters).range(from, to),
      undefined,
      { continueUntilEmpty: true },
    )
    return rows.map(mapInvoice)
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'No se pudieron cargar las facturas.')
  }
}

/** Same filters as CSV, but no document fields, relations or page state in the summary. */
export async function loadFilteredInvoiceTotal(tenantId: string, filters: InvoiceSelectionFilters) {
  const rows = await fetchAllPages<{ total_cents: number; paid_cents: number }>(
    (from, to) =>
      filteredQuery(tenantId, filters, 'total_cents,paid_cents')
        .order('id', { ascending: true })
        .range(from, to),
    'No se pudo calcular el total de las facturas filtradas.',
    { continueUntilEmpty: true },
  )
  return rows.reduce((sum, row) => {
    const total = Number(row.total_cents)
    return (
      sum + (filters.collection === 'todas' ? total : Math.max(0, total - Number(row.paid_cents)))
    )
  }, 0)
}

export async function loadInvoiceCollectionTotals(tenantId: string, today: string) {
  const invoices = await fetchAllPages<{
    total_cents: number
    paid_cents: number
    due_date: string
  }>(
    (from, to) =>
      createBrowserSupabaseClient()
        .from('invoices')
        .select('total_cents,paid_cents,due_date')
        .eq('tenant_id', tenantId)
        .gt('outstanding_cents', 0)
        .order('id', { ascending: true })
        .range(from, to),
    'No se pudieron calcular los saldos de facturas.',
    { continueUntilEmpty: true },
  )
  return invoices.reduce(
    (totals, invoice) => {
      const balance = Math.max(0, Number(invoice.total_cents) - Number(invoice.paid_cents))
      if (balance > 0) {
        totals.pendingCents += balance
        if (String(invoice.due_date) < today) totals.overdueCents += balance
      }
      return totals
    },
    { pendingCents: 0, overdueCents: 0 },
  )
}

export async function loadInvoice(
  tenantId: string,
  invoiceId: string,
): Promise<InvoiceListItem | null> {
  const { data, error } = await createBrowserSupabaseClient()
    .from('invoices')
    .select('*,clients(name),estimates(number)')
    .eq('tenant_id', tenantId)
    .eq('id', invoiceId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? mapInvoice(data as Record<string, unknown>) : null
}
