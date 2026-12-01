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
import type { WorkDraftTarget } from '../domain/work-billing-queue'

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
  const [busy, setBusy] = useState<string | null>(null)
  const inFlight = useRef(false)
  const active = useRef(true)
  const query = useQuery(workBillingQueueQuery(tenantId, userId, page, workId))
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
      {query.isSuccess && !query.data.items.length ? (
        <p className="border-border text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
          {workId
            ? 'Este trabajo ya no tiene pendientes visibles o no está terminado.'
            : 'No hay pendientes de facturación en esta página de trabajos terminados.'}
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
