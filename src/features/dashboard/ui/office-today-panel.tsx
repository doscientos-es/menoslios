import { ArrowRight, CalendarDots, ClipboardText, Receipt } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { pendingReportReviewsQuery } from '@/features/visits'
import { formatEuros } from '@/shared/domain/money'

const actionClass =
  'group hover:bg-muted/60 focus-visible:ring-ring flex h-full min-h-14 min-w-0 items-start gap-3 rounded-lg px-2 py-3 text-left outline-none focus-visible:ring-2 motion-safe:transition-colors'

export function OfficeTodayPanel({
  tenantId,
  today,
  overdueTotal,
}: {
  tenantId: string
  today: string
  overdueTotal: number
}) {
  const reports = useQuery(pendingReportReviewsQuery(tenantId))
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
        Qué toca hoy
      </h2>
      <ul className="divide-border grid min-w-0 divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
        <li className="min-w-0 md:px-4 md:first:pl-0 md:last:pr-0">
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
        <li className="min-w-0 md:px-4 md:first:pl-0 md:last:pr-0">
          <Link to="/trabajos" search={{ tab: 'revision' }} className={actionClass}>
            <Action
              icon={<ClipboardText aria-hidden="true" />}
              title="Partes por revisar"
              detail={reviewDetail}
              announce
            />
          </Link>
        </li>
        <li className="min-w-0 md:px-4 md:first:pl-0 md:last:pr-0">
          <Link
            to="/facturas"
            search={{ tab: 'emitidas', cobro: 'vencidas' }}
            className={actionClass}
          >
            <Action
              icon={<Receipt aria-hidden="true" />}
              title="Facturas vencidas"
              detail={
                overdueTotal > 0
                  ? `${formatEuros(overdueTotal)} pendientes en el resumen.`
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
      <span className="text-primary mt-0.5 grid size-6 shrink-0 place-items-center [&>svg]:size-5">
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
