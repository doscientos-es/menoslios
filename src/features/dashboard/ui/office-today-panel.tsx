import { ArrowRight, CalendarDots, ClipboardText, FileText, Receipt } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { workBillingQueueQuery } from '@/features/invoices'
import { pendingReportReviewsQuery } from '@/features/visits'
import { pendingWorkSchedulingQuery } from '@/features/work-orders'
import { formatEuros } from '@/shared/domain/money'

const actionClass =
  'group hover:bg-muted/60 focus-visible:ring-ring flex h-full min-w-0 items-start gap-2.5 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 motion-safe:transition-colors'

export function OfficeTodayPanel({
  tenantId,
  userId,
  today,
  estimatesWaiting,
  overdueCount,
  overdueTotal,
}: {
  tenantId: string
  userId: string
  today: string
  estimatesWaiting: number
  overdueCount: number
  overdueTotal: number
}) {
  const reports = useQuery(pendingReportReviewsQuery(tenantId))
  const scheduling = useQuery(pendingWorkSchedulingQuery(tenantId))
  const billing = useQuery(workBillingQueueQuery(tenantId, userId))
  // The summary covers every analysed completed work, not just the first page of the list.
  const billingSummary = billing.data?.summary
  const billingActions = billingSummary ? billingSummary.ready + billingSummary.inReview : undefined
  let schedulingDetail = 'Abre los trabajos pendientes de programar.'
  if (scheduling.fetchStatus === 'paused') {
    schedulingDetail = 'Conéctate para comprobar los trabajos.'
  } else if (scheduling.isPending || scheduling.isFetching) {
    schedulingDetail = 'Comprobando trabajos pendientes…'
  } else if (scheduling.isError) {
    schedulingDetail = 'No se pudo comprobar. Puedes abrir la lista.'
  } else {
    const count = scheduling.data
    schedulingDetail =
      count === 0
        ? 'No hay trabajos aceptados sin programar.'
        : `${count} ${count === 1 ? 'trabajo pendiente' : 'trabajos pendientes'} · Programar ahora.`
  }
  let billingDetail = 'Abre la bandeja de trabajos terminados.'
  if (billing.fetchStatus === 'paused') {
    billingDetail = 'Conéctate para comprobar los trabajos por facturar.'
  } else if (billing.isPending || billing.isFetching) {
    billingDetail = 'Comprobando partes listos para facturar…'
  } else if (billing.isError) {
    billingDetail = 'No se pudo comprobar. Puedes abrir la bandeja.'
  } else if (billingActions === 0) {
    billingDetail = billingSummary?.truncated
      ? `No hay borradores pendientes entre los ${billingSummary.analysed} últimos trabajos terminados.`
      : 'No hay borradores pendientes de preparar o revisar.'
  } else if (billingActions !== undefined && billingActions > 0) {
    const oldest = billingSummary?.oldestActionableAt
    billingDetail = `${billingActions} ${billingActions === 1 ? 'trabajo con acciones' : 'trabajos con acciones'}${oldest ? ` · el más antiguo terminó el ${oldest.slice(0, 10)}` : ''} · Preparar borradores.`
  }
  let reviewDetail = 'Consulta la cola de partes cerrados.'
  if (reports.fetchStatus === 'paused') {
    reviewDetail = 'Conéctate para comprobar la cola.'
  } else if (reports.isPending || reports.isFetching) {
    reviewDetail = 'Comprobando la cola…'
  } else if (reports.isError) {
    reviewDetail = 'No se pudo comprobar. Puedes abrir la cola.'
  } else if (reports.data.hasMore) {
    reviewDetail = `Más de ${reports.data.items.length} pendientes.`
  } else {
    const count = reports.data.items.length
    reviewDetail =
      count === 0
        ? 'No hay partes pendientes.'
        : count === 1
          ? '1 parte pendiente.'
          : `${count} partes pendientes.`
  }

  return (
    <section aria-labelledby="office-today-title" className="min-w-0 space-y-2">
      <h2 id="office-today-title" className="text-base font-semibold">
        Bandeja de oficina
      </h2>
      <ul className="grid min-w-0 gap-x-2 gap-y-1 md:grid-cols-2 xl:grid-cols-3">
        <li className="min-w-0">
          <Link
            to="/presupuestos"
            search={{ seguimiento: 'sin-respuesta' }}
            className={actionClass}
          >
            <Action
              icon={<FileText aria-hidden="true" />}
              title="Presupuestos sin respuesta"
              detail={
                estimatesWaiting === 0
                  ? 'No hay propuestas esperando respuesta.'
                  : `${estimatesWaiting} ${estimatesWaiting === 1 ? 'presupuesto pendiente' : 'presupuestos pendientes'} · Revisar seguimiento.`
              }
            />
          </Link>
        </li>
        <li className="min-w-0">
          <Link
            to="/trabajos"
            search={{ tab: 'anteriores', estado: 'ready', sinProgramar: 'si' }}
            className={actionClass}
          >
            <Action
              icon={<CalendarDots aria-hidden="true" />}
              title="Trabajos por programar"
              detail={schedulingDetail}
              announce
            />
          </Link>
        </li>
        <li className="min-w-0">
          <Link to="/facturas" search={{ tab: 'trabajos' }} className={actionClass}>
            <Action
              icon={<Receipt aria-hidden="true" />}
              title="Partes listos para facturar"
              detail={billingDetail}
              announce
            />
          </Link>
        </li>
        <li className="min-w-0">
          <Link
            to="/trabajos"
            search={{ tab: 'planificacion', period: 'day', date: today }}
            hash="agenda-por-resolver"
            className={actionClass}
          >
            <Action
              icon={<CalendarDots aria-hidden="true" />}
              title="Visitas de hoy por cubrir"
              detail="Sin asignación o con una ausencia confirmada."
            />
          </Link>
        </li>
        <li className="min-w-0">
          <Link to="/trabajos" search={{ tab: 'revision' }} className={actionClass}>
            <Action
              icon={<ClipboardText aria-hidden="true" />}
              title="Partes por revisar"
              detail={reviewDetail}
              announce
            />
          </Link>
        </li>
        <li className="min-w-0">
          <Link
            to="/facturas"
            search={{ tab: 'emitidas', cobro: 'vencidas' }}
            className={actionClass}
          >
            <Action
              icon={<Receipt aria-hidden="true" />}
              title="Facturas vencidas"
              detail={
                overdueCount > 0
                  ? `${overdueCount} ${overdueCount === 1 ? 'factura vencida' : 'facturas vencidas'} · ${formatEuros(overdueTotal)} pendientes. Reclamar el cobro.`
                  : 'Abre las emitidas con saldo y vencimiento pasado.'
              }
            />
          </Link>
        </li>
      </ul>
    </section>
  )
}

function Action({
  icon,
  title,
  detail,
  announce,
}: {
  icon: ReactNode
  title: string
  detail: string
  announce?: boolean
}) {
  return (
    <>
      <span className="text-primary grid size-5 shrink-0 place-items-center [&>svg]:size-4">
        {icon}
      </span>
      <span className="min-w-0 flex-1 wrap-anywhere">
        <span className="block text-sm font-semibold">{title}</span>
        <span
          aria-live={announce ? 'polite' : undefined}
          className="text-muted-foreground block text-[0.8125rem] leading-snug"
        >
          {detail}
        </span>
      </span>
      <ArrowRight
        aria-hidden="true"
        className="text-muted-foreground mt-1 size-4 shrink-0 group-hover:translate-x-1 motion-safe:transition-transform"
      />
    </>
  )
}
