import { Card, CardContent, CardHeader, CardTitle } from '@doscientos/ui'
import { CalendarBlank, Clock } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

import {
  absenceTypeLabels,
  vacationRequestStatusLabels,
  type VacationRequest,
} from '../domain/vacation-request'

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${value}T12:00:00.000Z`),
  )
}

function dateParts(value: string) {
  const parts = new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatToParts(new Date(`${value}T12:00:00.000Z`))
  return {
    day: parts.find((part) => part.type === 'day')?.value ?? '',
    month: parts.find((part) => part.type === 'month')?.value.replace('.', '') ?? '',
    year: parts.find((part) => part.type === 'year')?.value ?? '',
  }
}

function inclusiveDays(startDate: string, endDate: string): number {
  return (
    Math.floor(
      (Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) /
        86_400_000,
    ) + 1
  )
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function DateTile({ label, value }: { label: string; value: string | null }) {
  if (!value) {
    return (
      <div className="bg-background/80 min-w-0 rounded-lg border px-3 py-2.5">
        <p className="text-muted-foreground text-xs">{label}</p>
        <p className="mt-1 text-sm font-medium">Sin confirmar</p>
      </div>
    )
  }

  const parts = dateParts(value)
  return (
    <div className="bg-background/80 min-w-0 rounded-lg border px-3 py-2.5">
      <p className="text-muted-foreground text-xs">{label}</p>
      <time
        dateTime={value}
        aria-label={`${label}: ${formatDate(value)}`}
        className="mt-1 flex flex-wrap items-baseline gap-x-1.5"
      >
        <span className="text-2xl leading-none font-semibold tabular-nums">{parts.day}</span>
        <span className="text-sm font-medium capitalize">
          {parts.month} {parts.year}
        </span>
      </time>
    </div>
  )
}

function requesterInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toLocaleUpperCase('es')
}

const statusClasses = {
  pending: 'border-warning/30 bg-warning/10 text-warning',
  needs_info: 'border-info/30 bg-info/10 text-info',
  approved: 'border-success/30 bg-success/10 text-success',
  rejected: 'border-destructive/30 bg-destructive/10 text-destructive',
  canceled: 'border-border bg-muted text-muted-foreground',
} as const

export function VacationRequestCard({
  request,
  showRequester = false,
  children,
}: {
  request: VacationRequest
  showRequester?: boolean
  children?: ReactNode
}) {
  const duration = request.endDate ? inclusiveDays(request.startDate, request.endDate) : null

  return (
    <Card className="border-l-primary/60 overflow-hidden border-l-4">
      <CardHeader className="gap-4 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold"
            >
              {showRequester ? (
                requesterInitials(request.requesterName)
              ) : (
                <CalendarBlank size={18} />
              )}
            </span>
            <div className="min-w-0 space-y-1">
              <CardTitle className="truncate text-base">
                {showRequester ? request.requesterName : 'Tu solicitud'}
              </CardTitle>
              <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="bg-muted rounded-full px-2 py-0.5 font-medium">
                  {absenceTypeLabels[request.absenceType]}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock aria-hidden="true" size={13} />
                  Solicitada el{' '}
                  <time dateTime={request.submittedAt}>{formatTimestamp(request.submittedAt)}</time>
                </span>
              </div>
            </div>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${statusClasses[request.status]}`}
            aria-label={`Estado: ${vacationRequestStatusLabels[request.status]}`}
          >
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {vacationRequestStatusLabels[request.status]}
          </span>
        </div>
        <div className="bg-muted/30 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-xl p-2">
          <DateTile label="Desde" value={request.startDate} />
          <div className="flex min-w-14 flex-col items-center gap-1 px-1">
            <div className="text-primary flex w-full items-center gap-1" aria-hidden="true">
              <span className="bg-border h-px flex-1" />
              <CalendarBlank size={16} />
              <span className="bg-border h-px flex-1" />
            </div>
            <span className="text-muted-foreground text-center text-[11px] leading-tight font-medium tabular-nums">
              {duration === null ? (
                <>
                  <span className="block">Duración</span>
                  <span className="block">pendiente</span>
                </>
              ) : (
                `${duration} ${duration === 1 ? 'día' : 'días'}`
              )}
            </span>
          </div>
          <DateTile label="Hasta" value={request.endDate} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {request.comment ? (
          <div className="border-primary/25 bg-muted/20 rounded-r-lg border-l-2 px-3 py-2.5">
            <p className="text-muted-foreground mb-1 text-xs font-medium">Comentario</p>
            <p className="whitespace-pre-line">{request.comment}</p>
          </div>
        ) : null}
        {request.informationRequestComment ? (
          <div className="border-info/30 bg-info/5 rounded-lg border p-3">
            <p className="font-medium">Información solicitada</p>
            <p className="mt-1 whitespace-pre-line">{request.informationRequestComment}</p>
            {request.requesterResponseComment ? (
              <p className="mt-2 whitespace-pre-line">
                <span className="font-medium">Tu respuesta: </span>
                {request.requesterResponseComment}
              </p>
            ) : null}
          </div>
        ) : null}
        {request.decidedAt ? (
          <div className="border-border space-y-1 border-t pt-3">
            <p>
              Decisión de {request.decidedByName} ·{' '}
              <time dateTime={request.decidedAt}>{formatTimestamp(request.decidedAt)}</time>
            </p>
            {request.decisionComment ? (
              <p className="whitespace-pre-line">{request.decisionComment}</p>
            ) : null}
          </div>
        ) : null}
        {children}
      </CardContent>
    </Card>
  )
}
