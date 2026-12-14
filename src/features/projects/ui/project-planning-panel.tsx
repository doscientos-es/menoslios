import { Badge, Button, buttonVariants } from '@doscientos/ui'
import { CalendarBlankIcon } from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { calendarDate, dateValue, moveDays, todayInMadrid } from '@/shared/lib/date-range'
import {
  calendarDays,
  calendarVisibleRange,
  eventIntersectsDay,
  type EventCalendarView,
} from '@/shared/lib/event-calendar'
import { useWidePlanningViewport } from '@/shared/lib/planning-viewport'
import { CalendarDetailsDialog } from '@/shared/ui/calendar-details-dialog'
import { CalendarToolbar } from '@/shared/ui/calendar-toolbar'
import { EventCalendar } from '@/shared/ui/event-calendar'
import { EmptyPanel } from '@/shared/ui/page-states'

import { projectCalendarQuery, type ProjectOverview } from '../application/project-actions'
import {
  projectPlannedPeriod,
  projectPlanningScope,
  projectVisitCalendarItem,
  projectVisitStatusLabels,
} from '../domain/project-planning'

const dayLabel = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })

export function ProjectPlanningPanel({ project }: { project: ProjectOverview }) {
  const scope = projectPlanningScope(project)
  if (!scope)
    return (
      <EmptyPanel
        icon={<CalendarBlankIcon />}
        title="Aún no hay planificación"
        description="El calendario estará disponible cuando se vincule el trabajo o contrato a este proyecto."
      />
    )
  return <ScopedProjectCalendar key={scope.kind + ':' + scope.id} project={project} scope={scope} />
}

function ScopedProjectCalendar({
  project,
  scope,
}: {
  project: ProjectOverview
  scope: NonNullable<ReturnType<typeof projectPlanningScope>>
}) {
  const plan =
    scope.kind === 'work' && project.status !== 'canceled'
      ? projectPlannedPeriod(project.plannedStartAt, project.plannedEndAt)
      : null
  const today = calendarDate(todayInMadrid())
  const [day, setDay] = useState(() =>
    plan && (today < plan.start || today >= plan.end) ? plan.start : today,
  )
  const wideViewport = useWidePlanningViewport()
  const [manualView, setView] = useState<EventCalendarView>()
  const view = manualView ?? (wideViewport ? 'month' : 'day')
  const [selectedId, setSelectedId] = useState<string>()
  const range = calendarVisibleRange(day, view)
  const visits = useQuery(projectCalendarQuery(project.tenantId, scope, range.from, range.to))
  const items = (visits.data ?? []).map(projectVisitCalendarItem)
  if (plan) items.push(plan)
  const selectedVisit = visits.data?.find((visit) => visit.id === selectedId)
  const selectedPlan = selectedId === plan?.id ? plan : null
  const days = calendarDays(day, view)
  const empty =
    visits.isSuccess && !items.some((item) => days.some((date) => eventIntersectsDay(item, date)))

  return (
    <section aria-label="Planificación del proyecto" className="min-w-0 space-y-3">
      <div className="border-border bg-card rounded-xl border p-2 sm:p-3">
        <CalendarToolbar
          value={day}
          view={view}
          today={today}
          onDateChange={setDay}
          onViewChange={setView}
          actions={
            scope.kind === 'work' ? (
              <Link
                to="/trabajos/$workOrderId"
                params={{ workOrderId: scope.id }}
                hash="planificacion"
                className={buttonVariants({
                  variant: 'outline',
                  size: 'sm',
                  className: 'max-md:min-h-11',
                })}
              >
                Abrir trabajo
              </Link>
            ) : (
              <Link
                to="/contratos/$contractId"
                params={{ contractId: scope.id }}
                className={buttonVariants({
                  variant: 'outline',
                  size: 'sm',
                  className: 'max-md:min-h-11',
                })}
              >
                Abrir contrato
              </Link>
            )
          }
        />
      </div>
      {visits.isPending ? (
        <output className="text-muted-foreground text-sm">Cargando visitas del proyecto…</output>
      ) : null}
      {visits.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-destructive">No se pudieron cargar las visitas del proyecto.</span>
          <Button size="sm" variant="outline" onPress={() => void visits.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {empty ? (
        <p className="text-muted-foreground text-sm">Sin actividad en este periodo.</p>
      ) : null}
      <EventCalendar
        aria-label="Calendario del proyecto"
        value={day}
        view={view}
        items={items}
        compactEmptyHours
        onDayClick={(date) => {
          setDay(date)
          setView('day')
        }}
        onItemClick={(item) => setSelectedId(item.id)}
      />
      {selectedVisit ? (
        <CalendarDetailsDialog
          title={selectedVisit.title}
          description="Visita del proyecto"
          onClose={() => setSelectedId(undefined)}
        >
          <Badge variant={selectedVisit.status === 'completed' ? 'success' : 'neutral'}>
            {projectVisitStatusLabels[selectedVisit.status]}
          </Badge>
          <p>
            {new Intl.DateTimeFormat('es-ES', {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: selectedVisit.timezone,
            }).formatRange(new Date(selectedVisit.startAt), new Date(selectedVisit.endAt))}
          </p>
          {selectedVisit.location ? (
            <p className="text-muted-foreground">{selectedVisit.location}</p>
          ) : null}
        </CalendarDetailsDialog>
      ) : null}
      {selectedPlan ? (
        <CalendarDetailsDialog
          title={selectedPlan.title}
          description="Fechas del trabajo, no una cita con el cliente."
          onClose={() => setSelectedId(undefined)}
        >
          <p>
            {dayLabel.formatRange(
              selectedPlan.start,
              calendarDate(moveDays(dateValue(selectedPlan.end), -1)),
            )}
          </p>
        </CalendarDetailsDialog>
      ) : null}
    </section>
  )
}
