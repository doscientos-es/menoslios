import { Button } from '@doscientos/ui'
import { ArrowRightIcon } from '@phosphor-icons/react'

import { calendarDate } from '@/shared/lib/date-range'

import type { WorkerVisitCompletionDelivery } from '../application/worker-visit-completion-outbox'
import type { PendingWorkerVisitCompletion } from '../application/worker-visit-completion-queue'

const dateLabel = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export function WorkerPendingVisitCompletions({
  pending,
  delivery,
  online,
  onOpen,
  onRetry,
  onDiscard,
  describeVisit,
}: {
  /** Names a pending close ("Centro Norte · 10:30") so several closes of one day are distinguishable. */
  describeVisit?: (visitId: string) => string | undefined
  pending: readonly PendingWorkerVisitCompletion[]
  delivery: WorkerVisitCompletionDelivery | null
  online: boolean
  onOpen: (day: string, visitId: string) => void
  onRetry: (item: PendingWorkerVisitCompletion) => void
  onDiscard: (item: PendingWorkerVisitCompletion) => void
}) {
  if (!pending.length && !delivery?.completed) return null

  return (
    <section
      aria-label="Finalizaciones pendientes"
      className="border-border bg-card min-w-0 space-y-3 rounded-xl border p-4"
    >
      <h2 className="font-semibold">Finalizaciones de visitas</h2>
      {delivery?.completed ? (
        <output className="text-sm">
          {delivery.completed}{' '}
          {delivery.completed === 1
            ? 'visita completada al sincronizar.'
            : 'visitas completadas al sincronizar.'}
        </output>
      ) : null}
      <ul className="divide-border divide-y">
        {pending.map((item) => (
          <li key={item.visitId} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
              <p className="min-w-0 font-medium wrap-break-word">
                {describeVisit?.(item.visitId) ?? 'Visita pendiente de cierre'}
              </p>
              <time className="text-muted-foreground text-sm" dateTime={item.visitDay}>
                {dateLabel.format(calendarDate(item.visitDay))}
              </time>
            </div>
            <p className="text-muted-foreground text-sm">
              {item.issue === 'review'
                ? 'Necesita revisión. La visita pudo cambiar en otro dispositivo; no se cerrará automáticamente.'
                : item.issue === 'retry'
                  ? 'No se pudo confirmar el cierre. La misma operación se conservará para reintentar.'
                  : online
                    ? 'Pendiente de sincronizar las fotos, incidencias, actividad y el parte guardado.'
                    : 'Guardada en este dispositivo. La visita no aparecerá completada hasta sincronizar.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="min-h-11"
                onPress={() => onOpen(item.visitDay, item.visitId)}
              >
                Abrir visita <ArrowRightIcon aria-hidden="true" />
              </Button>
              {item.issue === 'retry' ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  onPress={() => onRetry(item)}
                >
                  Reintentar cierre
                </Button>
              ) : null}
              {item.issue === 'review' ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  onPress={() => onDiscard(item)}
                >
                  Quitar cierre pendiente y revisar
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
