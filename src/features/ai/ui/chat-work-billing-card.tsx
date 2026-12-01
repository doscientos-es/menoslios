import { Button } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import {
  visitBillingReviewsQuery,
  workBillingQueueQuery,
  workBillingReason,
} from '@/features/invoices'

import { ChatProposal } from './chat-presentation'

const linkClass =
  'text-primary focus-visible:ring-ring inline-flex min-h-11 items-center rounded text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2'

export function ChatWorkBillingCard({
  tenantId,
  userId,
  onOpen,
}: {
  tenantId: string
  userId: string
  onOpen: () => void
}) {
  // Read only inside the app. Titles, amounts and blockers are not sent back to the model.
  const queue = useQuery(workBillingQueueQuery(tenantId, userId))
  const visits = useQuery(visitBillingReviewsQuery(tenantId, userId))
  const review = visits.data?.reviews[0]
  const candidates = queue.data?.items.slice(0, review ? 2 : 3) ?? []
  return (
    <ChatProposal title="Trabajos por facturar">
      {queue.isPending ? (
        <output className="text-muted-foreground text-sm">Comprobando trabajos terminados…</output>
      ) : null}
      {queue.isError ? (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          <span>No se pudo comprobar la facturación.</span>
          <Button type="button" size="sm" variant="outline" onPress={() => void queue.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {queue.isSuccess ? (
        candidates.length ? (
          <ul className="divide-border divide-y">
            {candidates.map((work) => {
              const item =
                work.items.find(({ action }) => action.kind !== 'blocked') ?? work.items[0]
              if (!item) return null
              return (
                <li key={work.id} className="space-y-0.5 py-2 text-sm">
                  <p className="font-medium wrap-break-word">{work.title}</p>
                  <p className="text-muted-foreground wrap-break-word">
                    {item.label} · {workBillingReason(item.action)}
                    {work.items.length > 1 ? ' Hay más conceptos para revisar.' : ''}
                  </p>
                  {item.action.kind === 'review' && work.items.length === 1 ? (
                    <Link
                      to="/facturas"
                      search={{
                        tab: 'borradores',
                        fuente: item.action.source,
                        borrador: item.action.draftId,
                      }}
                      className={linkClass}
                      onClick={onOpen}
                    >
                      Revisar borrador
                    </Link>
                  ) : (
                    <Link
                      to="/facturas"
                      search={{ tab: 'trabajos', trabajo: work.id }}
                      className={linkClass}
                      onClick={onOpen}
                    >
                      Ver facturación de este trabajo
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">
            {queue.data.hasNext
              ? 'No hay trabajos pendientes entre los más recientes. Abre la lista para comprobar los anteriores.'
              : 'No he encontrado trabajos terminados pendientes.'}
          </p>
        )
      ) : null}
      {review ? (
        <div className="border-border space-y-0.5 border-t pt-2 text-sm">
          <p className="font-medium wrap-break-word">Visita: {review.visitTitle}</p>
          <p className="text-muted-foreground">
            {review.reportGate === 'missing'
              ? 'Falta cerrar el parte.'
              : review.reportGate === 'unreviewed'
                ? 'El último parte cerrado está pendiente de revisión.'
                : review.status === 'pending'
                  ? 'Parte revisado. Falta decidir si la visita va aparte.'
                  : 'Parte revisado. Comprueba el importe y si ya hay una factura.'}
          </p>
          <Link
            to="/facturas"
            search={{ tab: 'visitas', visita: review.visitId }}
            className={linkClass}
            onClick={onOpen}
          >
            Revisar visita
          </Link>
        </div>
      ) : null}
      {visits.isError ? (
        <p className="text-muted-foreground text-sm">
          No se pudo comprobar el estado de los partes de visita.
        </p>
      ) : null}
      <Link to="/facturas" search={{ tab: 'trabajos' }} className={linkClass} onClick={onOpen}>
        Abrir trabajos por facturar
      </Link>
    </ChatProposal>
  )
}
