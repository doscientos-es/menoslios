import { toCalendarWallTime } from '@/shared/lib/calendar-wall-time'
import { calendarDate, dateValue, moveDays } from '@/shared/lib/date-range'
import { atCalendarMinutes, type CalendarEvent } from '@/shared/lib/event-calendar'

export type ProjectPlanningScope = { kind: 'work'; id: string } | { kind: 'contract'; id: string }

export function projectPlanningScope(project: {
  destination: ProjectPlanningScope['kind'] | null
  workOrderId: string | null
  contractId: string | null
}): ProjectPlanningScope | null {
  if (project.destination === 'work' && project.workOrderId)
    return { kind: 'work', id: project.workOrderId }
  if (project.destination === 'contract' && project.contractId)
    return { kind: 'contract', id: project.contractId }
  return null
}

const calendarTimezone = 'Europe/Madrid'

/** Planning dates describe scope, not a calendar appointment. The civil end day is inclusive. */
export function projectPlannedPeriod(
  startAt: string | null,
  endAt: string | null,
): CalendarEvent | null {
  const anchor = startAt ?? endAt
  if (!anchor) return null
  const toDay = (instant: string) => dateValue(toCalendarWallTime(instant, calendarTimezone))
  const start = toDay(anchor)
  const end = endAt ? toDay(endAt) : start
  if (end < start) return null
  return {
    id: 'project-plan',
    title: startAt ? 'Periodo previsto' : 'Fin previsto',
    start: atCalendarMinutes(calendarDate(start), 0),
    end: atCalendarMinutes(calendarDate(moveDays(end, 1)), 0),
    allDay: true,
    tone: 'muted',
  }
}

export const projectVisitStatusLabels = {
  scheduled: 'Planificada',
  in_progress: 'En curso',
  completed: 'Completada',
  skipped: 'Omitida',
  canceled: 'Cancelada',
} as const

export type ProjectCalendarVisit = {
  id: string
  title: string
  startAt: string
  endAt: string
  timezone: string
  location: string | null
  status: keyof typeof projectVisitStatusLabels
}

const visitTones = {
  scheduled: 'primary',
  in_progress: 'warning',
  completed: 'success',
  skipped: 'muted',
  canceled: 'muted',
} as const satisfies Record<ProjectCalendarVisit['status'], CalendarEvent['tone']>

export function projectVisitCalendarItem(visit: ProjectCalendarVisit): CalendarEvent {
  return {
    id: visit.id,
    title: visit.title,
    start: toCalendarWallTime(visit.startAt, visit.timezone),
    end: toCalendarWallTime(visit.endAt, visit.timezone),
    tone: visitTones[visit.status],
    description: projectVisitStatusLabels[visit.status],
  }
}
