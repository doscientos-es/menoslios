import type { Estimate } from '@/shared/domain/types'

export type EstimateFollowUp = 'todos' | 'sin-respuesta' | 'fecha-pasada'
type FollowableEstimate = Pick<Estimate, 'status' | 'validUntil'>

export function validateEstimateFollowUpSearch(search: Record<string, unknown>): {
  seguimiento?: Exclude<EstimateFollowUp, 'todos'>
  estado?: 'draft' | 'sent' | 'accepted' | 'rejected'
  tipo?: 'work' | 'contract'
} {
  const v = search.seguimiento
  const s = search.estado
  const t = search.tipo
  return {
    ...(v === 'sin-respuesta' || v === 'fecha-pasada' ? { seguimiento: v } : {}),
    ...(s === 'draft' || s === 'sent' || s === 'accepted' || s === 'rejected' ? { estado: s } : {}),
    ...(t === 'work' || t === 'contract' ? { tipo: t } : {}),
  }
}

export function hasEstimateValidity(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
}

export function matchesEstimateFollowUp(
  estimate: FollowableEstimate,
  scope: EstimateFollowUp,
  today: string,
): boolean {
  return (
    scope === 'todos' ||
    (estimate.status === 'sent' &&
      (scope === 'sin-respuesta' ||
        (hasEstimateValidity(estimate.validUntil) && estimate.validUntil < today)))
  )
}

/** What the office should do next. A pending customer request always comes first. */
export type EstimateNextAction = 'responder-cambio' | 'renovar' | 'contactar' | 'esperar'

export function estimateNextAction(
  estimate: FollowableEstimate,
  today: string,
  hasPendingChange: boolean,
): EstimateNextAction | null {
  if (estimate.status !== 'sent') return null
  if (hasPendingChange) return 'responder-cambio'
  if (matchesEstimateFollowUp(estimate, 'fecha-pasada', today)) return 'renovar'
  return estimate.validUntil && hasEstimateValidity(estimate.validUntil) ? 'contactar' : 'esperar'
}

export const estimateNextActionLabels: Record<EstimateNextAction, string> = {
  'responder-cambio': 'Responder a su petición de cambios',
  renovar: 'Caducado: prepara una versión nueva',
  contactar: 'Sigue vigente: puedes contactar',
  esperar: 'Sin fecha de vigencia',
}

export function compareEstimateValidity(a: FollowableEstimate, b: FollowableEstimate): number {
  const first = hasEstimateValidity(a.validUntil) ? a.validUntil : '9999-12-31'
  const second = hasEstimateValidity(b.validUntil) ? b.validUntil : '9999-12-31'
  return first.localeCompare(second)
}
