import { Button, toast } from '@doscientos/ui'
import { ArrowUpRight, FileText } from '@phosphor-icons/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { formatEuros } from '@/shared/domain/money'
import { WorkerLoading } from '@/shared/ui/worker-state'

import {
  createMilestoneInvoiceDraft,
  createWorkExtraInvoiceDraft,
  invoiceDraftsQueryKey,
} from '../application/invoice-draft-actions'
import {
  workBillingQueueKey,
  workBillingQueueQuery,
  workBillingReason,
} from '../application/work-billing-queue-actions'
import type { WorkBillingOrder, WorkDraftTarget } from '../domain/work-billing-queue'

const quantityFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })

function formatMinutes(minutes: number) {
  const wholeMinutes = Math.round(minutes)
  const hours = Math.floor(wholeMinutes / 60)
  const remainingMinutes = wholeMinutes % 60
  if (hours && remainingMinutes) return `${hours} h ${remainingMinutes} min`
  if (hours) return `${hours} h`
  return `${remainingMinutes} min`
}

export function WorkBillingQueue({
  tenantId,
  userId,
  workId,
}: {
  tenantId: string
  userId: string
  workId?: string
}) {
  const [page, setPage] = useState(0)
  const [order, setOrder] = useState<WorkBillingOrder>('prioridad')
  const [busy, setBusy] = useState<string | null>(null)
  const inFlight = useRef(false)
  const active = useRef(true)
  const query = useQuery(workBillingQueueQuery(tenantId, userId, page, workId, order))
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])

  async function prepare(key: string, target: WorkDraftTarget) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(key)
    try {
      const draftId =
        target.source === 'milestone'
          ? await createMilestoneInvoiceDraft({ tenantId, ...target })
          : await createWorkExtraInvoiceDraft({ tenantId, extraId: target.extraId })
      if (!active.current) return
      void queryClient.invalidateQueries({
        queryKey: invoiceDraftsQueryKey(target.source, tenantId),
      })
      void queryClient.invalidateQueries({ queryKey: workBillingQueueKey(tenantId, userId) })
      await navigate({
        to: '/facturas',
        search: { tab: 'borradores', fuente: target.source, borrador: draftId },
      })
    } catch (error) {
      if (!active.current) return
      toast.error('No se pudo preparar el borrador', {
        description: error instanceof Error ? error.message : 'Comprueba el estado del trabajo.',
      })
      void query.refetch()
    } finally {
      inFlight.current = false
      if (active.current) setBusy(null)
    }
  }

  return (
    <section aria-label="Trabajos por facturar" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Trabajos por facturar</h2>
          <p className="text-muted-foreground text-sm">
            Revisa los hitos y extras de trabajos terminados que no tienen una factura vinculada.
            Comprueba las facturas emitidas fuera de Menos Líos antes de emitir.
          </p>
        </div>
        <Link
          to="/facturas"
          search={{ tab: workId ? 'trabajos' : 'visitas' }}
          className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 rounded text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2"
        >
          {workId ? 'Ver todos los trabajos' : 'Revisar partes y visitas'}
          <ArrowUpRight aria-hidden="true" size={14} />
        </Link>
      </div>
      {query.isPending ? <WorkerLoading label="Comprobando trabajos por facturar…" /> : null}
      {query.isError ? (
        <div
          role="alert"
          className="border-border flex flex-wrap items-center gap-3 rounded-lg border p-3"
        >
          <p className="text-sm">No se pudo comprobar el estado de facturación de los trabajos.</p>
          <Button size="sm" variant="outline" onPress={() => void query.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {query.isSuccess && !workId ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-muted-foreground text-sm tabular-nums">
            {query.data.summary.ready} listos para preparar · {query.data.summary.inReview} con
            borrador por revisar · {query.data.summary.blocked} bloqueados
            {query.data.summary.truncated
              ? ` · analizados los ${query.data.summary.analysed} últimos trabajos terminados`
              : ''}
          </p>
          <div role="group" aria-label="Orden de la lista" className="flex gap-1">
            {(
              [
                ['prioridad', 'Lo más urgente primero'],
                ['recientes', 'Más recientes'],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                variant={order === value ? 'default' : 'outline'}
                aria-pressed={order === value}
                onPress={() => {
                  setOrder(value)
                  setPage(0)
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {query.isSuccess && !query.data.items.length ? (
        <p className="border-border text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
          {workId
            ? 'Este trabajo ya no tiene pendientes visibles o no está terminado.'
            : 'No hay pendientes de facturación entre los trabajos terminados analizados.'}
        </p>
      ) : null}
      {query.isSuccess && query.data.items.length > 0 ? (
        <ul className="border-border bg-card divide-border divide-y rounded-xl border">
          {query.data.items.map((work) => (
            <li key={work.id} className="min-w-0 space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold wrap-break-word">{work.title}</h3>
                  <p className="text-muted-foreground text-sm">
                    {work.clientName ?? 'Cliente sin identificar'}
                    {work.completedAt
                      ? ` · ${new Date(work.completedAt).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })}`
                      : ''}
                  </p>
                </div>
                <Link
                  to="/trabajos/$workOrderId"
                  params={{ workOrderId: work.id }}
                  className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center rounded text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2"
                >
                  Ver trabajo
                </Link>
              </div>
              <details className="border-border rounded-lg border px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium">
                  Datos del cierre y comprobaciones
                </summary>
                <div className="mt-3 grid gap-4 text-sm md:grid-cols-2">
                  <section aria-label="Partidas del presupuesto aceptado">
                    <h4 className="font-medium">Partidas del presupuesto aceptado</h4>
                    {work.evidence.budgetLines?.length ? (
                      <ul className="mt-1 list-inside list-disc">
                        {work.evidence.budgetLines.map((line, index) => (
                          <li key={`${line.description}:${line.unit}:${index}`}>
                            {line.description} · {quantityFormat.format(line.quantity)} {line.unit}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-muted-foreground mt-1">
                        No se pudo recuperar el desglose publicado; comprueba el presupuesto de
                        origen.
                      </p>
                    )}
                  </section>
                  <section aria-label="Horas y materiales registrados">
                    <h4 className="font-medium">Horas y materiales registrados</h4>
                    <p className="text-muted-foreground mt-1">
                      Tiempo:{' '}
                      {work.evidence.laborMinutes
                        ? formatMinutes(work.evidence.laborMinutes)
                        : 'sin registrar'}
                    </p>
                    {work.evidence.materials.length ? (
                      <ul className="mt-1 list-inside list-disc">
                        {work.evidence.materials.map((entry) => (
                          <li key={`${entry.description}:${entry.unit}`}>
                            {entry.description} · {quantityFormat.format(entry.quantity)}{' '}
                            {entry.unit}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-muted-foreground mt-1">No hay consumos registrados.</p>
                    )}
                    <p className="text-muted-foreground mt-1 text-xs">
                      Son cantidades del parte, no precios de venta. No se añaden importes por horas
                      o materiales automáticamente.
                    </p>
                  </section>
                  <section aria-label="Comprobaciones previas a emitir" className="md:col-span-2">
                    <h4 className="font-medium">Comprobaciones previas a emitir</h4>
                    <ul className="text-muted-foreground mt-1 list-inside list-disc">
                      {work.evidence.incompleteVisits ? (
                        <li>
                          {work.evidence.incompleteVisits} visita(s) asociada(s) sin completar.
                        </li>
                      ) : null}
                      {work.evidence.missingReports ? (
                        <li>{work.evidence.missingReports} parte(s) cerrado(s) sin informe.</li>
                      ) : null}
                      {work.evidence.unreviewedReports ? (
                        <li>
                          {work.evidence.unreviewedReports} parte(s) pendiente(s) de revisión.
                        </li>
                      ) : null}
                      {work.evidence.pendingBillingDecisions ? (
                        <li>
                          {work.evidence.pendingBillingDecisions} visita(s) aún sin decisión de
                          facturación.
                        </li>
                      ) : null}
                      {work.evidence.materialsPendingReview ? (
                        <li>
                          {work.evidence.materialsPendingReview} consumo(s) solicitado(s) para
                          revisión de oficina.
                        </li>
                      ) : null}
                      {!work.evidence.laborMinutes && !work.evidence.materials.length ? (
                        <li>Confirma si faltan horas o materiales por registrar.</li>
                      ) : null}
                      {!work.evidence.incompleteVisits &&
                      !work.evidence.missingReports &&
                      !work.evidence.unreviewedReports &&
                      !work.evidence.pendingBillingDecisions &&
                      !work.evidence.materialsPendingReview &&
                      (work.evidence.laborMinutes || work.evidence.materials.length) ? (
                        <li>
                          Sin incidencias de cierre conocidas; revisa el borrador y su importe.
                        </li>
                      ) : null}
                    </ul>
                  </section>
                </div>
              </details>
              <ul className="border-border divide-border divide-y rounded-lg border">
                {work.items.map(({ key, label, action }) => (
                  <li
                    key={key}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0 text-sm wrap-break-word">
                      <p className="font-medium">{label}</p>
                      <p className="text-muted-foreground">{workBillingReason(action)}</p>
                    </div>
                    {action.kind === 'review' ? (
                      <Link
                        to="/facturas"
                        search={{
                          tab: 'borradores',
                          fuente: action.source,
                          borrador: action.draftId,
                        }}
                        aria-label={`Revisar borrador de ${label}, ${work.title}`}
                        className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2"
                      >
                        <FileText size={16} aria-hidden="true" />
                        Revisar borrador · {formatEuros(action.totalCents)}
                      </Link>
                    ) : action.kind === 'prepare' ? (
                      <Button
                        type="button"
                        className="min-h-11"
                        size="sm"
                        variant="outline"
                        isDisabled={busy !== null}
                        onPress={() => void prepare(key, action.target)}
                      >
                        {busy === key ? 'Preparando…' : 'Preparar borrador'}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}
      {!workId && query.isSuccess && (page > 0 || query.data.hasNext) ? (
        <nav
          className="flex flex-wrap items-center gap-2"
          aria-label="Páginas de trabajos terminados"
        >
          <Button
            size="sm"
            variant="outline"
            isDisabled={page === 0}
            onPress={() => setPage((current) => current - 1)}
          >
            Anterior
          </Button>
          <span className="text-sm">Página {page + 1}</span>
          <Button
            size="sm"
            variant="outline"
            isDisabled={!query.data.hasNext}
            onPress={() => setPage((current) => current + 1)}
          >
            Siguiente
          </Button>
        </nav>
      ) : null}
    </section>
  )
}
