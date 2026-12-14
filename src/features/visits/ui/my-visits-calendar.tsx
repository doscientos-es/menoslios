import { Button } from '@doscientos/ui'
import { CaretRightIcon, ClockIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { calendarDate, dateValue, moveDays, todayInMadrid } from '@/shared/lib/date-range'
import {
  calendarTime,
  calendarVisibleRange,
  eventIntersectsDay,
  type CalendarEvent,
} from '@/shared/lib/event-calendar'
import { CalendarDetailsDialog } from '@/shared/ui/calendar-details-dialog'
import { CalendarToolbar } from '@/shared/ui/calendar-toolbar'
import { EventCalendar } from '@/shared/ui/event-calendar'
import { WorkerLoading, WorkerState } from '@/shared/ui/worker-state'

import { listMyVisits, type VisitStatus } from '../application/visit-actions'
import { workerWeekSummary } from '../domain/worker-week-summary'
import { toCalendarWallTime } from './agenda-calendar'
import { useWidePlanningViewport } from './agenda-viewport'
import { groupVisitsByContractDay, type VisitCalendarGroup } from './visit-calendar-groups'
import { WorkerVisitStatus } from './worker-visit-status'

import './my-visits-calendar.css'

const dateLabel = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' })
const weekDayLabel = new Intl.DateTimeFormat('es-ES', { weekday: 'short' })
const countLabel = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`
const statusLabels = {
  scheduled: 'Planificada',
  in_progress: 'En curso',
  completed: 'Completada',
  skipped: 'Omitida',
  canceled: 'Cancelada',
} satisfies Record<VisitStatus, string>
const statusTones = {
  scheduled: 'primary',
  in_progress: 'warning',
  completed: 'success',
  skipped: 'muted',
  canceled: 'muted',
} satisfies Record<VisitStatus, NonNullable<CalendarEvent['tone']>>

type WorkerCalendarView = 'week' | 'month'
const viewOptions: ReadonlyArray<{ id: WorkerCalendarView; label: string }> = [
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mes' },
]

export function MyVisitsCalendar({
  tenantId,
  userId,
  online,
  date,
  onDateChange,
  onSelectDay,
  onOpenVisit,
}: {
  tenantId: string
  userId: string
  online: boolean
  date: string
  onDateChange: (date: string) => void
  onSelectDay: (date: string) => void
  onOpenVisit: (date: string, contractId: string | null, visitId: string) => void
}) {
  const [view, setView] = useState<WorkerCalendarView>('week')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const wide = useWidePlanningViewport()
  const value = calendarDate(date)
  const today = todayInMadrid()
  const { from, to } = calendarVisibleRange(value, view)
  const visits = useQuery({
    queryKey: ['my-visits', tenantId, 'calendar', userId, from, to],
    queryFn: async () => {
      // The assigned-visits API accepts at most 32 calendar days per request.
      const firstEnd = moveDays(from, 31) < to ? moveDays(from, 31) : to
      if (firstEnd === to) return listMyVisits(tenantId, from, to)
      const [first, rest] = await Promise.all([
        listMyVisits(tenantId, from, firstEnd),
        listMyVisits(tenantId, moveDays(firstEnd, 1), to),
      ])
      return [...first, ...rest]
    },
  })
  const groups =
    view === 'month'
      ? groupVisitsByContractDay(visits.data ?? [])
      : (visits.data ?? []).map((visit): VisitCalendarGroup => ({
          id: visit.id,
          title: visit.title,
          start: toCalendarWallTime(visit.scheduled_start_at, visit.timezone),
          end: toCalendarWallTime(visit.scheduled_end_at, visit.timezone),
          visits: [visit],
        }))
  const byId = new Map(groups.map((group) => [group.id, group]))
  const selected = selectedId ? byId.get(selectedId) : undefined
  const items = groups.map((group): CalendarEvent => {
    const [visit] = group.visits
    const single = group.visits.length === 1
    return {
      id: group.id,
      title: group.title,
      start: group.start,
      end: group.end,
      description: single
        ? [statusLabels[visit.status], visit.client_name].filter(Boolean).join(' · ')
        : `${group.visits.length} visitas`,
      tone:
        single || group.visits.every((item) => item.status === visit.status)
          ? statusTones[visit.status]
          : 'primary',
    }
  })
  const summary = view === 'week' && visits.data ? workerWeekSummary(from, visits.data) : null
  const compactWeek = view === 'week' && !wide
  const dayItems = compactWeek ? items.filter((item) => eventIntersectsDay(item, value)) : items
  const changeDate = (nextDate: string) => {
    setSelectedId(null)
    onDateChange(nextDate)
  }

  return (
    <section className="min-w-0 space-y-3" aria-label="Calendario de mis visitas">
      <CalendarToolbar
        value={value}
        view={view}
        today={calendarDate(today)}
        onDateChange={(day) => changeDate(dateValue(day))}
        actions={
          <fieldset className="bg-muted inline-flex min-w-0 gap-0.5 rounded-lg p-0.5">
            <legend className="sr-only">Vista del calendario</legend>
            {viewOptions.map(({ id, label }) => (
              <Button
                key={id}
                size="sm"
                className="max-md:min-h-11"
                variant={view === id ? 'outline' : 'ghost'}
                aria-pressed={view === id}
                onPress={() => {
                  setSelectedId(null)
                  setView(id)
                }}
              >
                {label}
              </Button>
            ))}
          </fieldset>
        }
      />
      {online && visits.isPending ? <WorkerLoading label="Cargando calendario…" /> : null}
      {!online ? (
        <output className="text-muted-foreground block text-sm">
          {visits.data
            ? 'Sin conexión. Se muestran los últimos datos de este calendario.'
            : 'Este calendario aún no está disponible sin conexión.'}
        </output>
      ) : null}
      {online && visits.isError && !visits.data ? (
        <WorkerState
          error
          title="No se pudo cargar el calendario"
          description="Comprueba tu conexión y vuelve a intentarlo."
          onRetry={() => void visits.refetch()}
        />
      ) : null}
      {online && visits.isError && visits.data ? (
        <div
          role="alert"
          className="border-border bg-card flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm"
        >
          El calendario no se pudo actualizar. Se muestran los datos anteriores.
          <Button variant="outline" size="sm" onPress={() => void visits.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {summary ? (
        <p className="text-muted-foreground text-sm">
          {summary.completed === 0 && summary.planned === 0
            ? 'No tienes visitas previstas ni hechas esta semana.'
            : `${countLabel(summary.completed, 'visita hecha', 'visitas hechas')} · ${countLabel(summary.planned, 'visita prevista', 'visitas previstas')}`}
        </p>
      ) : null}
      {summary && compactWeek ? (
        <fieldset className="grid min-w-0 grid-cols-7 gap-0.5" aria-label="Días de la semana">
          {summary.days.map(({ date: day, completed, planned }) => {
            const localDay = calendarDate(day)
            const selectedDay = day === date
            const counts =
              completed + planned
                ? `${countLabel(completed, 'hecha', 'hechas')} · ${countLabel(planned, 'prevista', 'previstas')}`
                : 'Sin visitas'
            return (
              <Button
                key={day}
                variant={selectedDay ? 'secondary' : 'ghost'}
                className="h-auto min-h-11 min-w-0 flex-col gap-0 px-0 py-1"
                aria-pressed={selectedDay}
                aria-current={day === today ? 'date' : false}
                aria-label={`${dateLabel.format(localDay)}: ${counts}`}
                onPress={() => changeDate(day)}
              >
                <span className="text-muted-foreground text-xs">
                  {weekDayLabel.format(localDay)}
                </span>
                <span className="text-base leading-none font-semibold">{localDay.getDate()}</span>
                <span
                  aria-hidden="true"
                  className={`mt-1 size-1 rounded-full ${completed + planned > 0 ? 'bg-primary' : 'bg-transparent'}`}
                />
              </Button>
            )
          })}
        </fieldset>
      ) : null}
      {visits.data && compactWeek && !dayItems.length ? (
        <p className="text-muted-foreground rounded-lg border px-3 py-5 text-center text-sm">
          No tienes visitas este día.
        </p>
      ) : null}
      {visits.data && (!compactWeek || dayItems.length) ? (
        <div className={view === 'month' ? 'my-visits-calendar-month min-w-0' : 'min-w-0'}>
          <EventCalendar
            aria-label={
              view === 'month'
                ? 'Visitas del mes'
                : compactWeek
                  ? 'Horario del día'
                  : 'Horario de la semana'
            }
            view={compactWeek ? 'day' : view}
            value={value}
            items={dayItems}
            showAllDay={false}
            compactEmptyHours
            onDayClick={(day) => onSelectDay(dateValue(day))}
            onItemClick={(item) => setSelectedId(item.id)}
            renderDayLabel={(day) =>
              view === 'month' ? (
                day.getDate()
              ) : (
                <span className="flex items-center justify-center gap-1">
                  <span className="text-muted-foreground">{weekDayLabel.format(day)}</span>
                  <span className="text-base font-semibold">{day.getDate()}</span>
                </span>
              )
            }
            renderDaySummary={
              view === 'month' && !wide
                ? (day) => {
                    const count = items.reduce(
                      (total, item) =>
                        total +
                        (eventIntersectsDay(item, day)
                          ? (byId.get(item.id)?.visits.length ?? 0)
                          : 0),
                      0,
                    )
                    return count ? (
                      <span className="my-visits-calendar-month__count">
                        {count}
                        <span className="sr-only"> {count === 1 ? 'visita' : 'visitas'}</span>
                      </span>
                    ) : null
                  }
                : undefined
            }
          />
        </div>
      ) : null}
      {selected ? (
        <CalendarDetailsDialog
          title={selected.title}
          description={dateLabel.format(selected.start)}
          onClose={() => setSelectedId(null)}
        >
          <VisitLinks
            groups={[selected]}
            onOpenVisit={(day, contractId, visitId) => {
              setSelectedId(null)
              onOpenVisit(day, contractId, visitId)
            }}
          />
        </CalendarDetailsDialog>
      ) : null}
    </section>
  )
}

function VisitLinks({
  groups,
  onOpenVisit,
}: {
  groups: VisitCalendarGroup[]
  onOpenVisit: (date: string, contractId: string | null, visitId: string) => void
}) {
  return (
    <ul className="divide-border divide-y">
      {groups.flatMap((group) =>
        group.visits.map((visit) => (
          <li key={visit.id} className="py-1">
            <Button
              variant="ghost"
              className="h-auto min-h-14 w-full justify-between gap-2 px-2 py-2 whitespace-normal"
              onPress={() =>
                onOpenVisit(dateValue(group.start), visit.contract_id ?? null, visit.id)
              }
            >
              <span className="min-w-0 flex-1 space-y-1 text-left">
                <span className="block leading-snug font-semibold wrap-break-word">
                  {visit.title}
                </span>
                <span className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
                    <ClockIcon aria-hidden="true" />
                    {calendarTime(toCalendarWallTime(visit.scheduled_start_at, visit.timezone))}–
                    {calendarTime(toCalendarWallTime(visit.scheduled_end_at, visit.timezone))}
                  </span>
                  <span className="min-w-0 wrap-break-word">
                    {[visit.client_name, visit.location_name].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <WorkerVisitStatus status={visit.status} />
                <CaretRightIcon aria-hidden="true" />
              </span>
            </Button>
          </li>
        )),
      )}
    </ul>
  )
}
