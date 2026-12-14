import { calendarDate, dateValue, moveDays } from '@/shared/lib/date-range'
import { atCalendarMinutes, type CalendarEvent } from '@/shared/lib/event-calendar'

export type WorkPlanDates = {
  mode: 'day' | 'range'
  allDay: boolean
  start: string
  end: string
  startTime: string
  endTime: string
}

type PlannedBounds = {
  planned_start_at: string | null
  planned_end_at: string | null
  planned_all_day?: boolean
}

function planLocalParts(value: string | null, allDay: boolean) {
  if (!value) return { day: '', time: '' }
  if (allDay) return { day: value.slice(0, 10), time: '' }
  const instant = new Date(value)
  const pad = (part: number) => String(part).padStart(2, '0')
  return {
    day: dateValue(instant),
    time: pad(instant.getHours()) + ':' + pad(instant.getMinutes()),
  }
}

export function workPlanDates(order: PlannedBounds): WorkPlanDates {
  const allDay = Boolean(
    order.planned_all_day || (!order.planned_start_at && !order.planned_end_at),
  )
  const start = planLocalParts(order.planned_start_at, allDay)
  const end = planLocalParts(order.planned_end_at, allDay)
  return {
    mode: end.day ? 'range' : 'day',
    allDay,
    start: start.day,
    end: end.day,
    startTime: start.time,
    endTime: end.time,
  }
}

const validDay = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) && dateValue(calendarDate(day)) === day
const validTime = (time: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)

export function writeWorkPlanDates(dates: WorkPlanDates) {
  const { start, mode, allDay, startTime, endTime } = dates
  const end = mode === 'range' ? dates.end : ''
  if (!start && !end) return { plannedStartAt: null, plannedEndAt: null, plannedAllDay: false }
  if (!validDay(start)) return 'Selecciona la fecha de inicio.'
  if (mode === 'range' && !validDay(end)) return 'Selecciona la fecha de fin.'
  if (end && end < start) return 'El fin previsto no puede ser anterior al inicio.'
  if (allDay)
    return {
      plannedStartAt: start + 'T00:00:00.000Z',
      plannedEndAt: end ? end + 'T00:00:00.000Z' : null,
      plannedAllDay: true,
    }
  if (!validTime(startTime) || (end && !validTime(endTime))) return 'Completa el horario previsto.'
  const startAt = new Date(start + 'T' + startTime)
  const endAt = end ? new Date(end + 'T' + endTime) : null
  if (endAt && endAt < startAt) return 'El fin previsto no puede ser anterior al inicio.'
  return {
    plannedStartAt: startAt.toISOString(),
    plannedEndAt: endAt?.toISOString() ?? null,
    plannedAllDay: false,
  }
}

export function plannedWorkCalendarEvent(
  order: PlannedBounds & { id: string; title: string },
): CalendarEvent | null {
  if (!order.planned_all_day || !order.planned_start_at) return null
  const from = order.planned_start_at.slice(0, 10)
  const through = order.planned_end_at?.slice(0, 10) ?? from
  if (!validDay(from) || !validDay(through) || through < from) return null
  return {
    id: 'work-plan:' + order.id,
    title: order.title,
    start: atCalendarMinutes(calendarDate(from), 0),
    end: atCalendarMinutes(calendarDate(moveDays(through, 1)), 0),
    allDay: true,
    tone: 'muted',
    description: 'Trabajo · Día completo',
  }
}
