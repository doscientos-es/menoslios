import { Button } from '@doscientos/ui'
import { ArrowRightIcon, CameraIcon, ClockIcon, NotePencilIcon } from '@phosphor-icons/react'

import { calendarDate } from '@/shared/lib/date-range'
import { VisitMapsAction } from '@/shared/ui/contact-actions'

import type { VisitSummary } from '../application/visit-actions'
import { localVisitDay } from '../domain/next-assigned-visit'

const weekday = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

export function WorkerDayHighlight({
  visit,
  today,
  now,
  busy,
  error,
  onOpen,
  onStart,
  onReport,
  recordsLocation = false,
}: {
  visit: VisitSummary
  today: string
  now: number
  busy: boolean
  error?: string | undefined
  onOpen: () => void
  onStart?: (() => void) | undefined
  onReport?: ((section?: 'notes' | 'photos') => void) | undefined
  recordsLocation?: boolean
}) {
  const active = visit.status === 'in_progress'
  const title = active ? 'Visita en curso' : 'Siguiente visita'
  const day = localVisitDay(visit)
  const label =
    day === today
      ? !active && Date.parse(visit.scheduled_start_at) <= now
        ? 'Pendiente de iniciar'
        : 'Hoy'
      : weekday.format(calendarDate(day))
  const time = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: visit.timezone,
  })
  return (
    <section
      aria-label={title}
      className="border-primary/20 bg-primary/5 grid min-w-0 gap-3 rounded-xl border p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5"
    >
      <div className="min-w-0 space-y-1">
        <h2 className="text-primary text-sm font-semibold">{title}</h2>
        <p className="text-xl leading-snug font-semibold wrap-break-word">{visit.title}</p>
        <p className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-sm">
          <ClockIcon aria-hidden="true" />
          <span className="capitalize">{label}</span> ·{' '}
          <span className="tabular-nums">
            <time dateTime={visit.scheduled_start_at}>
              {time.format(new Date(visit.scheduled_start_at))}
            </time>
            {' – '}
            <time dateTime={visit.scheduled_end_at}>
              {time.format(new Date(visit.scheduled_end_at))}
            </time>
          </span>
        </p>
        {visit.location_name ? (
          <p className="text-muted-foreground text-sm wrap-break-word">{visit.location_name}</p>
        ) : null}
        <div className="min-w-0 wrap-anywhere">
          <VisitMapsAction
            address={visit.address}
            label={`Cómo llegar a la ${title.toLowerCase()}, ${visit.title}, en Google Maps`}
          />
        </div>
      </div>
      <div className="grid min-w-0 gap-1">
        <Button
          className="min-h-11 justify-center"
          isDisabled={Boolean(onStart && busy)}
          onPress={onStart ?? (onReport ? () => onReport() : onOpen)}
        >
          {onStart
            ? busy
              ? 'Iniciando…'
              : 'Iniciar visita'
            : onReport
              ? 'Abrir parte'
              : 'Ver visita'}
          {!busy ? <ArrowRightIcon aria-hidden="true" /> : null}
        </Button>
        {onStart && recordsLocation ? (
          <p className="text-muted-foreground text-xs">
            Se registran la hora y una ubicación puntual.
          </p>
        ) : null}
        {onReport ? (
          <div className="grid grid-cols-2 gap-1">
            <Button
              variant="ghost"
              className="min-h-11 justify-center"
              onPress={() => onReport('notes')}
            >
              <NotePencilIcon aria-hidden="true" /> Notas
            </Button>
            <Button
              variant="ghost"
              className="min-h-11 justify-center"
              onPress={() => onReport('photos')}
            >
              <CameraIcon aria-hidden="true" /> Fotos
            </Button>
          </div>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm sm:col-span-2">
          {error}
        </p>
      ) : null}
    </section>
  )
}
