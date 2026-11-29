import type { VisitReportDeliveryIssue } from '../application/visit-report-local-draft'

export function workerReportDeliveryState(
  issue: VisitReportDeliveryIssue | undefined,
  online: boolean,
  visitClosed = false,
) {
  if (visitClosed || issue === 'review') return 'review'
  if (!online) return 'offline'
  if (issue === 'retry') return 'retry'
  return 'ready'
}

export const workerReportDeliveryLabels = {
  review: 'Requiere revisión',
  offline: 'Esperando conexión',
  retry: 'Se puede reintentar',
  ready: 'Pendiente de enviar',
} as const
