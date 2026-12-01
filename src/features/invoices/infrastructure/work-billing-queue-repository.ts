import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'
import { fetchAllPages } from '@/shared/lib/supabase/fetch-all-pages'

import { classifyWorkBilling, type WorkBillingCandidate } from '../domain/work-billing-queue'

const pageSize = 20

type WorkRow = {
  id: string
  title: string
  client_id: string
  origin_estimate_id: string | null
  actual_end_at: string | null
}
type Scoped<T> = T & { work_order_id: string }
type Input = Parameters<typeof classifyWorkBilling>[0]
type MilestoneRow = Input['milestones'][number] & { estimate_id: string }
type ExtraRow = Scoped<Input['extras'][number]>
type OriginRow = NonNullable<Input['origin']>
type DraftRow = { id: string; total_cents: number }

function byParent<K extends string, T extends Record<K, string>>(rows: readonly T[], key: K) {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const group = groups.get(row[key]) ?? []
    if (!groups.has(row[key])) groups.set(row[key], group)
    group.push(row)
  }
  return groups
}

export async function listWorkBillingQueue(tenantId: string, page = 0, workId?: string) {
  const db = createBrowserSupabaseClient()
  const scope = db
    .from('work_orders')
    .select('id,title,client_id,origin_estimate_id,actual_end_at')
    .eq('tenant_id', tenantId)
    .eq('status', 'completed')
  // Pagination is over completed work. Filtered pages do not imply a company-wide total.
  if (workId) scope.eq('id', workId)
  const { data, error } = await scope
    .order('actual_end_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize)
  if (error) throw new Error(error.message)
  const raw = (data ?? []) as WorkRow[]
  const work = raw.slice(0, pageSize)
  const hasNext = raw.length > pageSize
  if (!work.length) return { items: [] as WorkBillingCandidate[], hasNext }

  const workIds = work.map(({ id }) => id)
  const estimates = [...new Set(work.flatMap(({ origin_estimate_id: id }) => (id ? [id] : [])))]
  const clientIds = [...new Set(work.map(({ client_id }) => client_id))]
  async function scopedRows<T>(table: string, columns: string, field: string, ids: string[]) {
    const all: T[] = []
    // An unusually large list of extras must not overflow PostgREST's request URL.
    for (let offset = 0; offset < ids.length; offset += 60) {
      const batch = ids.slice(offset, offset + 60)
      const rows = await fetchAllPages<T>((from, to) =>
        db
          .from(table)
          .select(columns)
          .eq('tenant_id', tenantId)
          .in(field, batch)
          .order(table === 'estimate_publications' ? 'estimate_id' : 'id')
          .range(from, to),
      )
      all.push(...rows)
    }
    return all
  }
  const [
    customers,
    origins,
    milestones,
    publications,
    milestoneDrafts,
    milestoneInvoices,
    extras,
    extraEvidence,
    extraDrafts,
  ] = await Promise.all([
    scopedRows<{ id: string; name: string }>('clients', 'id,name', 'id', clientIds),
    scopedRows<OriginRow>(
      'estimates',
      'id,client_id,status,conversion_destination',
      'id',
      estimates,
    ),
    scopedRows<MilestoneRow>(
      'estimate_milestones',
      'id,estimate_id,label,percent,position',
      'estimate_id',
      estimates,
    ),
    scopedRows<{ estimate_id: string; total: number | null }>(
      'estimate_publications',
      'estimate_id,total:snapshot->agreement->price->totalCents',
      'estimate_id',
      estimates,
    ),
    scopedRows<DraftRow & { milestone_id: string; status: string }>(
      'invoice_milestone_drafts',
      'id,milestone_id,total_cents,status',
      'estimate_id',
      estimates,
    ),
    scopedRows<{ estimate_id: string; milestone_id: string | null }>(
      'invoices',
      'id,estimate_id,milestone_id',
      'estimate_id',
      estimates,
    ),
    scopedRows<ExtraRow>(
      'work_order_extras',
      'id,work_order_id,description,status,price_cents,vat_rate',
      'work_order_id',
      workIds,
    ),
    scopedRows<{ extra_id: string; decision: string }>(
      'work_extra_decisions',
      'id,extra_id,decision',
      'work_order_id',
      workIds,
    ),
    scopedRows<DraftRow & { work_extra_id: string; status: string }>(
      'invoice_work_extra_drafts',
      'id,work_extra_id,total_cents,status',
      'work_order_id',
      workIds,
    ),
  ])
  const extraInvoices = await scopedRows<{ work_extra_id: string }>(
    'invoices',
    'id,work_extra_id',
    'work_extra_id',
    extras.map(({ id }) => id),
  )
  const clients = new Map(customers.map(({ id, name }) => [id, name]))
  const originById = new Map(origins.map((row) => [row.id, row]))
  const sums = new Map(
    publications.flatMap(({ estimate_id, total }) =>
      typeof total === 'number' && Number.isSafeInteger(total)
        ? [[estimate_id, total] as const]
        : [],
    ),
  )
  const milestonesByEstimate = byParent(milestones, 'estimate_id')
  const extrasByWork = byParent(extras, 'work_order_id')
  const billedMilestones = new Set(
    milestoneInvoices.flatMap(({ milestone_id }) => (milestone_id ? [milestone_id] : [])),
  )
  const billedExtras = new Set(extraInvoices.map(({ work_extra_id }) => work_extra_id))
  for (const draft of milestoneDrafts) {
    if (draft.status === 'issued') billedMilestones.add(draft.milestone_id)
  }
  for (const draft of extraDrafts) {
    if (draft.status === 'issued') billedExtras.add(draft.work_extra_id)
  }
  const ambiguous = new Set(
    milestoneInvoices
      .filter(({ milestone_id }) => !milestone_id)
      .map(({ estimate_id }) => estimate_id),
  )
  const openMilestones = new Map(
    milestoneDrafts
      .filter(({ status }) => status === 'draft')
      .map((draft) => [draft.milestone_id, draft]),
  )
  const openExtras = new Map(
    extraDrafts
      .filter(({ status }) => status === 'draft')
      .map((draft) => [draft.work_extra_id, draft]),
  )
  const approvals = new Set(
    extraEvidence.filter(({ decision }) => decision === 'approved').map(({ extra_id }) => extra_id),
  )
  const items = work.flatMap(({ id, title, client_id, actual_end_at, origin_estimate_id }) => {
    const parts = classifyWorkBilling({
      clientId: client_id,
      originEstimateId: origin_estimate_id,
      origin: originById.get(origin_estimate_id ?? ''),
      agreedTotal: sums.get(origin_estimate_id ?? ''),
      milestones: milestonesByEstimate.get(origin_estimate_id ?? '') ?? [],
      extras: extrasByWork.get(id) ?? [],
      approvedExtraIds: approvals,
      milestoneDrafts: openMilestones,
      extraDrafts: openExtras,
      billedMilestones,
      billedExtras,
      hasUnallocatedInvoice: origin_estimate_id !== null && ambiguous.has(origin_estimate_id),
    })
    return parts.length
      ? [
          {
            id,
            title,
            clientName: clients.get(client_id) ?? null,
            completedAt: actual_end_at,
            items: parts,
          },
        ]
      : []
  })
  return { items, hasNext }
}
