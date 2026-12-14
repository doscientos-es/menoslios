import type { InvoiceDraftSource } from '@/features/invoices/domain/invoice-draft'
import type { InvoiceStatus } from '@/shared/domain/types'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export type ProjectInvoiceScope = {
  tenantId: string
  estimateId: string
  workOrderId: string | null
  contractId: string | null
}

type IssuedInvoiceRow = {
  id: string
  number: string
  issued_at: string
  total_cents: number
  outstanding_cents: number
  settlement_status: InvoiceStatus
}

type DraftInvoiceRow = {
  id: string
  concept: string
  created_at: string
  due_date: string | null
  total_cents: number
}

const pageSize = 10
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

const coverageVisit =
  'service_visit_billing_reviews!service_visit_billing_reviews_coverage_invoice_fk(visit:service_visits!inner(id))'

// Filter from invoice rows through exact, tenant-bound foreign keys. Empty embeds
// are used only for existence, so an invoice matching multiple paths is returned once.
export async function listProjectIssuedInvoices(
  scope: ProjectInvoiceScope,
  page: number,
  signal: AbortSignal,
) {
  const { tenantId, estimateId, workOrderId, contractId } = scope
  if (!uuid.test(estimateId)) throw new Error('Identificador de proyecto no válido.')
  const select = ['id,number,issued_at,total_cents,outstanding_cents,settlement_status']
  const matches = ['estimate_id.eq.' + estimateId]
  if (workOrderId) {
    select.push(
      'extra:work_order_extras!invoices_work_extra_tenant_fk()',
      'work_visit:' + coverageVisit,
    )
    matches.push('extra.not.is.null', 'work_visit.not.is.null')
  }
  if (contractId) {
    select.push(
      'period:contract_billing_periods!invoices_contract_period_tenant_fk()',
      'contract_visit:' + coverageVisit,
    )
    matches.push('period.not.is.null', 'contract_visit.not.is.null')
  }

  let query = createBrowserSupabaseClient()
    .from('invoices')
    .select(select.join(','))
    .eq('tenant_id', tenantId)
    .eq('status', 'issued')
  if (workOrderId) {
    query = query
      .eq('extra.work_order_id', workOrderId)
      .eq('work_visit.visit.work_order_id', workOrderId)
  }
  if (contractId) {
    query = query
      .eq('period.contract_id', contractId)
      .eq('contract_visit.visit.contract_id', contractId)
  }
  const { data, error } = await query
    .or(matches.join(','))
    .order('issued_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize)
    .abortSignal(signal)
    .overrideTypes<IssuedInvoiceRow[], { merge: false }>()
  if (error) throw new Error(error.message)
  return { items: (data ?? []).slice(0, pageSize), hasMore: (data?.length ?? 0) > pageSize }
}

const draftOrigin = {
  milestone: 'estimate_id',
  work_extra: 'work_order_id',
  contract_period: 'contract_id',
} as const

export type ProjectDraftOffsets = Record<InvoiceDraftSource, number>

export async function listProjectDraftInvoices(
  scope: ProjectInvoiceScope,
  offsets: ProjectDraftOffsets,
  signal: AbortSignal,
) {
  const sources: [InvoiceDraftSource, string | null][] = [
    ['milestone', scope.estimateId],
    ['work_extra', scope.workOrderId],
    ['contract_period', scope.contractId],
  ]
  const db = createBrowserSupabaseClient()
  const records = await Promise.all(
    sources.flatMap(([source, id]) => (id ? [loadDrafts(source, id)] : [])),
  )
  const rows = records
    .flat()
    .sort((a, b) => descending(a.created_at, b.created_at) || descending(a.id, b.id))
  const items = rows.slice(0, pageSize)
  const nextOffsets = { ...offsets }
  // Each source only advances by rows actually displayed in the merged page.
  for (const row of items) nextOffsets[row.source] += 1
  return { items, nextOffsets: rows.length > pageSize ? nextOffsets : null }

  async function loadDrafts(source: InvoiceDraftSource, id: string) {
    const { data, error } = await db
      .from('invoice_' + source + '_drafts')
      .select('id,concept,created_at,due_date,total_cents')
      .eq('tenant_id', scope.tenantId)
      .eq(draftOrigin[source], id)
      .eq('status', 'draft')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offsets[source], offsets[source] + pageSize)
      .abortSignal(signal)
      .overrideTypes<DraftInvoiceRow[], { merge: false }>()
    if (error) throw new Error(error.message)
    return (data ?? []).map((row) => ({ ...row, source }))
  }
}

function descending(a: string, b: string) {
  // PostgREST returns these timestamps with a consistent timezone and full precision.
  // Match each source's SQL order instead of truncating fractions to milliseconds.
  return a === b ? 0 : a > b ? -1 : 1
}
