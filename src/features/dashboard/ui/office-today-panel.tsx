import { ArrowRight, CalendarDots, ClipboardText, Receipt } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { pendingReportReviewsQuery } from '@/features/visits'
import { formatEuros } from '@/shared/domain/money'

const actionClass =
  'border-border bg-card hover:bg-muted focus-visible:ring-ring flex h-full min-h-14 min-w-0 items-center gap-3 rounded-lg border px-3 py-2.5 text-left outline-none focus-visible:ring-2 motion-safe:transition-colors'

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
    <section
      aria-labelledby="office-today-title"
      className="border-border bg-muted/45 min-w-0 space-y-2.5 rounded-xl border p-3 sm:p-4"
    >
      <h2 id="office-today-title" className="text-base font-semibold">
        Qué toca hoy
      </h2>
      <ul className="grid min-w-0 gap-2 md:grid-cols-3">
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
      <span className="bg-primary/10 text-primary grid size-9 shrink-0 place-items-center rounded-md [&>svg]:size-5">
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
      <ArrowRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
    </>
  )
}
