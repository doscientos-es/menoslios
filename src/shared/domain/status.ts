/**
 * Mapa semántico único de estados → variante de Badge.
 *
 * Un color = un significado en toda la app (Geist: el color es significado,
 * no decoración). Las etiquetas viven en cada dominio; aquí solo se decide
 * el color, para que el mismo estado no se pinte distinto según la pantalla.
 *
 * - `pending` (pendiente de empezar) es neutro: esperar no es un problema.
 * - `awaitingAction` es warning: algo pendiente de confirmación o revisión
 *   que necesita que alguien actúe (p. ej. un cobro pendiente de confirmar
 *   o un correo por revisar). No confundir con `pending`.
 * - `issued` (emitida) es neutro: una factura emitida no es un éxito,
 *   todavía queda cobrarla o enviarla.
 * - `paused` y `expired` son warning: el contrato necesita atención
 *   (reanudar o renovar), pero no es un error.
 */
export type SemanticStatus =
  | 'draft'
  | 'pending'
  | 'scheduled'
  | 'sent'
  | 'inProgress'
  | 'completed'
  | 'accepted'
  | 'active'
  | 'paid'
  | 'issued'
  | 'rejected'
  | 'canceled'
  | 'paused'
  | 'expired'
  | 'needsReview'
  | 'awaitingAction'
  | 'archived'
  | 'empty'

export type StatusVariant = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export const statusVariantByMeaning: Record<SemanticStatus, StatusVariant> = {
  draft: 'neutral',
  pending: 'neutral',
  scheduled: 'info',
  sent: 'info',
  inProgress: 'info',
  completed: 'success',
  accepted: 'success',
  active: 'success',
  paid: 'success',
  issued: 'neutral',
  rejected: 'danger',
  canceled: 'danger',
  paused: 'warning',
  expired: 'warning',
  needsReview: 'warning',
  awaitingAction: 'warning',
  archived: 'neutral',
  empty: 'neutral',
}

export function statusVariant(meaning: SemanticStatus): StatusVariant {
  return statusVariantByMeaning[meaning]
}
