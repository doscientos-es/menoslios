import { milestoneAmounts } from '@/shared/domain/estimate'

export type WorkDraftTarget =
  | { source: 'milestone'; estimateId: string; milestoneId: string }
  | { source: 'work_extra'; extraId: string }

export type WorkBillingAction =
  | { kind: 'review'; draftId: string; totalCents: number; source: WorkDraftTarget['source'] }
  | { kind: 'prepare'; target: WorkDraftTarget }
  | { kind: 'blocked'; reason: string }

export type WorkBillingItem = { key: string; label: string; action: WorkBillingAction }

export type WorkBillingCandidate = {
  id: string
  title: string
  clientName: string | null
  completedAt: string | null
  evidence: WorkBillingEvidence
  items: WorkBillingItem[]
}

export type WorkBillingEvidence = {
  budgetLines: Array<{ description: string; quantity: number; unit: string }> | null
  laborMinutes: number
  materials: Array<{ description: string; quantity: number; unit: string }>
  materialsPendingReview: number
  completedVisits: number
  incompleteVisits: number
  missingReports: number
  unreviewedReports: number
  pendingBillingDecisions: number
}

export type WorkFieldEntryEvidence = {
  id: string
  kind: string
  description: string
  quantity: number
  unit: string
  supersedes_id: string | null
  office_review_requested: boolean
}

/** Uses only current field entries: a correction replaces, rather than adds to, its predecessor. */
export function summarizeWorkFieldEntries(entries: readonly WorkFieldEntryEvidence[]) {
  const superseded = new Set(
    entries.flatMap(({ supersedes_id }) => (supersedes_id ? [supersedes_id] : [])),
  )
  let laborMinutes = 0
  let materialsPendingReview = 0
  const materials = new Map<string, { description: string; quantity: number; unit: string }>()
  for (const entry of entries) {
    if (superseded.has(entry.id)) continue
    if (entry.office_review_requested) materialsPendingReview += 1
    if (entry.kind === 'labor' && entry.unit === 'min') {
      if (Number.isFinite(entry.quantity) && entry.quantity > 0) laborMinutes += entry.quantity
      continue
    }
    if (!['material', 'spare', 'product'].includes(entry.kind)) continue
    const description = entry.description.trim()
    const unit = entry.unit.trim()
    if (!description || !unit || !Number.isFinite(entry.quantity) || entry.quantity <= 0) continue
    const key = `${description.toLocaleLowerCase()}\u0000${unit.toLocaleLowerCase()}`
    const prior = materials.get(key)
    materials.set(key, {
      description: prior?.description ?? description,
      quantity: (prior?.quantity ?? 0) + entry.quantity,
      unit: prior?.unit ?? unit,
    })
  }
  return { laborMinutes, materialsPendingReview, materials: [...materials.values()] }
}

/** Reads the immutable accepted estimate snapshot; malformed/legacy snapshots stay explicitly unknown. */
export function publishedEstimateLineItems(snapshot: unknown) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null
  const estimate = (snapshot as { estimate?: unknown }).estimate
  if (!estimate || typeof estimate !== 'object' || Array.isArray(estimate)) return null
  const lines = (estimate as { estimate_lines?: unknown }).estimate_lines
  if (!Array.isArray(lines)) return null
  return lines.flatMap((line) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) return []
    const row = line as Record<string, unknown>
    const description = typeof row.description === 'string' ? row.description.trim() : ''
    const unit = typeof row.unit === 'string' ? row.unit.trim() : ''
    const quantity =
      typeof row.quantity === 'number'
        ? row.quantity
        : typeof row.quantity === 'string'
          ? Number(row.quantity)
          : Number.NaN
    return description && unit && Number.isFinite(quantity) && quantity > 0
      ? [{ description, quantity, unit }]
      : []
  })
}

type Draft = { id: string; total_cents: number }
type Milestone = { id: string; label: string; percent: number; position: number }
type Extra = {
  id: string
  description: string
  status: string
  price_cents: number
  vat_rate: number
}
type BillingOrigin = {
  id: string
  client_id: string
  status: string
  conversion_destination: string
}

const isBillableAmount = (cents: number) =>
  Number.isSafeInteger(cents) && cents > 0 && cents <= 9_000_000_000_000_000

export function classifyWorkBilling(input: {
  clientId: string
  originEstimateId: string | null
  origin: BillingOrigin | undefined
  agreedTotal: number | undefined
  milestones: readonly Milestone[]
  extras: readonly Extra[]
  approvedExtraIds: ReadonlySet<string>
  milestoneDrafts: ReadonlyMap<string, Draft>
  extraDrafts: ReadonlyMap<string, Draft>
  billedMilestones: ReadonlySet<string>
  billedExtras: ReadonlySet<string>
  hasUnallocatedInvoice: boolean
}): WorkBillingItem[] {
  const {
    clientId,
    originEstimateId,
    origin,
    agreedTotal,
    milestones,
    extras,
    approvedExtraIds,
    milestoneDrafts,
    extraDrafts,
    billedMilestones,
    billedExtras,
    hasUnallocatedInvoice,
  } = input
  const items: WorkBillingItem[] = []
  function baseBlock(reason: string) {
    items.push({ key: 'work', label: 'Trabajo', action: { kind: 'blocked', reason } })
  }

  if (!originEstimateId) {
    baseBlock('Sin presupuesto aceptado vinculado. Comprueba el importe acordado con el cliente.')
  } else if (!origin || origin.id !== originEstimateId || origin.client_id !== clientId) {
    baseBlock('No se pudo verificar el presupuesto y el cliente de origen.')
  } else if (hasUnallocatedInvoice) {
    baseBlock('Ya hay una factura del presupuesto sin hito asociado. Comprueba qué cubre.')
  } else if (origin.status !== 'accepted') {
    baseBlock('El presupuesto vinculado no figura como aceptado.')
  } else if (origin.conversion_destination !== 'work') {
    baseBlock('El acuerdo se factura por periodo. Revisa los periodos del contrato.')
  } else if (!milestones.length) {
    baseBlock('El presupuesto no tiene plazos de pago facturables.')
  } else {
    const ordered = [...milestones].sort(
      (left, right) => left.position - right.position || left.id.localeCompare(right.id),
    )
    const remaining = ordered.filter(({ id, percent }) => percent > 0 && !billedMilestones.has(id))
    const completePaymentPlan =
      ordered.every(({ percent }) => Number.isFinite(percent) && percent >= 0 && percent <= 100) &&
      ordered.reduce((total, { percent }) => total + Math.round(percent * 100), 0) === 10_000
    // Existing drafts already have the exact database amount. Reuse shared split
    // only to determine whether there is payable value on a published full plan.
    const priced =
      agreedTotal !== undefined && isBillableAmount(agreedTotal) && completePaymentPlan
        ? new Map(
            milestoneAmounts(ordered, agreedTotal).map(({ id, amountCents }) => [id, amountCents]),
          )
        : undefined
    for (const { id, label } of remaining) {
      const draft = milestoneDrafts.get(id)
      const amount = priced?.get(id)
      if (!draft && amount === 0) continue
      items.push({
        key: id,
        label: label || 'Hito de pago',
        action: draft
          ? {
              kind: 'review',
              source: 'milestone',
              draftId: draft.id,
              totalCents: draft.total_cents,
            }
          : amount !== undefined && isBillableAmount(amount)
            ? {
                kind: 'prepare',
                target: { source: 'milestone', estimateId: originEstimateId, milestoneId: id },
              }
            : {
                kind: 'blocked',
                reason: completePaymentPlan
                  ? 'No se pudo confirmar el importe publicado de este hito.'
                  : 'El reparto de pagos del presupuesto está incompleto.',
              },
      })
    }
    if (!ordered.some(({ percent }) => percent > 0)) {
      baseBlock('El presupuesto no tiene plazos de pago con importe asociado.')
    }
  }

  for (const extra of extras) {
    if (billedExtras.has(extra.id) || extra.status === 'rejected') continue
    const draft = extraDrafts.get(extra.id)
    const allowed = extra.status === 'approved' && approvedExtraIds.has(extra.id)
    const gross = extra.price_cents + Math.round((extra.price_cents * extra.vat_rate) / 100)
    items.push({
      key: extra.id,
      label: extra.description || 'Extra del trabajo',
      action: !allowed
        ? { kind: 'blocked', reason: 'Falta la aprobación registrada del extra.' }
        : draft
          ? {
              kind: 'review',
              source: 'work_extra',
              draftId: draft.id,
              totalCents: draft.total_cents,
            }
          : isBillableAmount(gross)
            ? { kind: 'prepare', target: { source: 'work_extra', extraId: extra.id } }
            : { kind: 'blocked', reason: 'El extra no tiene un importe facturable válido.' },
    })
  }
  return items
}

export type WorkBillingOrder = 'prioridad' | 'recientes'

export type WorkBillingSummary = {
  /** Completed works with something pending, among the ones analysed. */
  total: number
  /** Works where an invoice draft can be prepared right now. */
  ready: number
  /** Works that already have a draft waiting for review. */
  inReview: number
  /** Works that cannot move forward until something is resolved. */
  blocked: number
  /** Completion date of the oldest work that someone can act on today. */
  oldestActionableAt: string | null
  analysed: number
  /** True when older completed works were not analysed. */
  truncated: boolean
}

/** 0 = a draft can be prepared, 1 = a draft awaits review, 2 = only blocked items. */
function workBillingRank(candidate: Pick<WorkBillingCandidate, 'items'>): 0 | 1 | 2 {
  if (candidate.items.some(({ action }) => action.kind === 'prepare')) return 0
  if (candidate.items.some(({ action }) => action.kind === 'review')) return 1
  return 2
}

/**
 * "prioridad" puts what can be billed first and, inside each group, the work that has been
 * waiting longest. "recientes" keeps the incoming order (newest completion first).
 */
export function orderWorkBilling<
  T extends Pick<WorkBillingCandidate, 'id' | 'items' | 'completedAt'>,
>(candidates: readonly T[], order: WorkBillingOrder): T[] {
  if (order === 'recientes') return [...candidates]
  return [...candidates].sort(
    (a, b) =>
      workBillingRank(a) - workBillingRank(b) ||
      (a.completedAt ?? '9999').localeCompare(b.completedAt ?? '9999') ||
      a.id.localeCompare(b.id),
  )
}

export function summarizeWorkBilling(
  candidates: readonly Pick<WorkBillingCandidate, 'items' | 'completedAt'>[],
  scan: { analysed: number; truncated: boolean },
): WorkBillingSummary {
  let ready = 0
  let inReview = 0
  let blocked = 0
  let oldest: string | null = null
  for (const candidate of candidates) {
    const rank = workBillingRank(candidate)
    if (rank === 0) ready++
    else if (rank === 1) inReview++
    else blocked++
    if (rank < 2 && candidate.completedAt && (!oldest || candidate.completedAt < oldest))
      oldest = candidate.completedAt
  }
  return {
    total: candidates.length,
    ready,
    inReview,
    blocked,
    oldestActionableAt: oldest,
    ...scan,
  }
}

export function workBillingReason(action: WorkBillingAction): string {
  if (action.kind === 'blocked') return action.reason
  const origin =
    (action.kind === 'review' ? action.source : action.target.source) === 'milestone'
      ? 'Hito de un presupuesto aceptado'
      : 'Extra con aprobación registrada'
  return `${origin}. ${action.kind === 'review' ? 'Borrador disponible.' : 'Se puede preparar el borrador.'}`
}
