import { Button } from '@doscientos/ui'
import { ArrowRightIcon, NotePencilIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { calendarDate } from '@/shared/lib/date-range'

import { listMyVisits, type VisitSummary } from '../application/visit-actions'
import {
  listVisitReportLocalDrafts,
  listenToVisitReportLocalDrafts,
} from '../application/visit-report-local-draft'
import { localVisitDay } from '../domain/next-assigned-visit'
import { visitDraftRanges } from '../domain/visit-draft-ranges'
import {
  workerReportDeliveryLabels,
  workerReportDeliveryState,
} from '../domain/worker-report-delivery'

const emptySnapshot = () => '[]'
const dateLabel = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export function WorkerPendingReports({
  dayVisits,
  onResume,
  online,
  queuedOnly = false,
  tenantId,
  today,
  userId,
}: {
  dayVisits: readonly VisitSummary[]
  onResume: (date: string, contractId: string | null, visitId: string) => void
  online: boolean
  queuedOnly?: boolean
  tenantId: string
  today: string
  userId: string
}) {
  const raw = useSyncExternalStore(
    listenToVisitReportLocalDrafts,
    () => JSON.stringify(listVisitReportLocalDrafts(userId, tenantId)),
    emptySnapshot,
  )
  const localDrafts = (JSON.parse(raw) as ReturnType<typeof listVisitReportLocalDrafts>).filter(
    ({ delivery }) => !queuedOnly || delivery === 'queued',
  )
  const draftsByVisit = new Map(localDrafts.map((draft) => [draft.visitId, draft]))
  const heading = queuedOnly ? 'Partes por enviar' : 'Partes pendientes en este dispositivo'
  const draftIds = new Set(localDrafts.map(({ visitId }) => visitId))
  const dayIds = new Set(dayVisits.map(({ id }) => id))
  const unresolved = localDrafts.filter(({ visitId }) => !dayIds.has(visitId))
  const ranges = visitDraftRanges(
    unresolved.map(({ day }) => day),
    today,
  )
  const otherDays = useQuery({
    queryKey: ['my-visits', tenantId, 'drafts', userId, ranges],
    enabled: online && unresolved.length > 0,
    queryFn: async () => {
      // Each request uses the existing assignment-scoped RPC, never browser metadata as authorization.
      // Limit concurrency while covering recorded dates, including older drafts.
      const matches: VisitSummary[] = []
      for (const { from, to } of ranges) matches.push(...(await listMyVisits(tenantId, from, to)))
      return matches
    },
  })
  const assigned = new Map(
    [...(otherDays.data ?? []), ...dayVisits]
      .filter(({ id }) => draftIds.has(id))
      .map((visit) => [visit.id, visit]),
  )
  const reports = [...assigned.values()].sort((a, b) =>
    b.scheduled_start_at.localeCompare(a.scheduled_start_at),
  )
  if (localDrafts.length === 0) return null
  return (
    <section
      aria-label={heading}
      className="border-border bg-card min-w-0 space-y-2 rounded-xl border p-4"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <NotePencilIcon aria-hidden="true" /> {heading}
      </h2>
      <p className="text-muted-foreground text-xs">
        {queuedOnly
          ? 'Estos partes están guardados aquí. Solo se retiran al confirmar la recepción.'
          : 'Los borradores no se envían a la empresa hasta que guardes el parte.'}
      </p>
      {!online ? (
        <output className="text-muted-foreground block text-sm">
          Sin conexión. Los partes se conservan; vuelve a conectarte para comprobar y enviar.
        </output>
      ) : null}
      <p className="text-muted-foreground text-xs">
        {localDrafts.length} {localDrafts.length === 1 ? 'parte local' : 'partes locales'}
      </p>
      {reports.length ? (
        <ul className="divide-border divide-y">
          {reports.map((visit) => {
            const day = localVisitDay(visit)
            const draft = draftsByVisit.get(visit.id)
            const closed = visit.status !== 'scheduled' && visit.status !== 'in_progress'
            const state =
              draft?.delivery === 'queued'
                ? workerReportDeliveryState(draft.deliveryIssue, online, closed)
                : null
            const action = state === 'review' ? 'Revisar parte' : 'Continuar parte'
            return (
              <li
                key={visit.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium wrap-break-word">{visit.title}</p>
                  {state ? (
                    <p className="text-warning text-xs">{workerReportDeliveryLabels[state]}</p>
                  ) : null}
                  {state === 'review' || state === 'retry' ? (
                    <p className="text-muted-foreground text-xs">
                      {state === 'review'
                        ? 'Abre el parte para revisar el borrador antes de continuar.'
                        : 'Abre el parte para reintentar el envío sin crear otro.'}
                    </p>
                  ) : null}
                  <time className="text-muted-foreground text-xs" dateTime={day}>
                    {dateLabel.format(calendarDate(day))}
                  </time>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  aria-label={`${action} de ${visit.title}`}
                  onPress={() => onResume(day, visit.contract_id ?? null, visit.id)}
                >
                  {action} <ArrowRightIcon aria-hidden="true" />
                </Button>
              </li>
            )
          })}
        </ul>
      ) : null}
      {online && unresolved.length > 0 && otherDays.isPending ? (
        <output className="text-muted-foreground text-sm">Buscando partes de otros días…</output>
      ) : null}
      {online && unresolved.length > 0 && otherDays.isError ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p role="alert">No se pudieron consultar los partes de otros días.</p>
          <Button size="sm" variant="outline" onPress={() => void otherDays.refetch()}>
            Reintentar partes
          </Button>
        </div>
      ) : null}
      {reports.length < localDrafts.length && (!online || otherDays.isSuccess) ? (
        <ul className="divide-border divide-y">
          {localDrafts
            .filter(({ visitId }) => !assigned.has(visitId))
            .map(({ visitId, day, delivery, deliveryIssue }) => (
              <li key={visitId} className="space-y-1 py-2 text-sm">
                <p className="font-medium">
                  Parte de visita{day ? ` · ${dateLabel.format(calendarDate(day))}` : ''}
                </p>
                <p className="text-muted-foreground">
                  {online
                    ? 'No se encontró una visita asignada para este borrador. Sigue en este dispositivo; consulta la asignación con tu oficina.'
                    : delivery === 'queued'
                      ? `${workerReportDeliveryLabels[workerReportDeliveryState(deliveryIssue, false)]}. Sigue en este dispositivo.`
                      : 'El borrador sigue en este dispositivo. Conéctate para comprobar su visita.'}
                </p>
              </li>
            ))}
        </ul>
      ) : null}
    </section>
  )
}
