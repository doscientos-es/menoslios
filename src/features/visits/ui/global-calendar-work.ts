import { toCalendarWallTime } from '@/shared/lib/calendar-wall-time'
import { calendarDate, moveDays } from '@/shared/lib/date-range'
import { atCalendarMinutes, type CalendarEvent } from '@/shared/lib/event-calendar'

import type { VisitSummary } from '../application/visit-actions'

type TimedPlan = {
  id: string
  title: string
  planned_start_at: string | null
  planned_end_at: string | null
}

/** Discard only an order already represented by a non-cancelled visit with its exact ID. */
export function plansWithoutVisit<T extends { id: string }>(
  plans: T[],
  visits: Pick<VisitSummary, 'work_order_id' | 'status'>[],
) {
  const represented = new Set(
    visits.flatMap((visit) =>
      visit.work_order_id && visit.status !== 'canceled' && visit.status !== 'skipped'
        ? [visit.work_order_id]
        : [],
    ),
  )
  return plans.filter((plan) => !represented.has(plan.id))
}

export function timedPlanEvent(plan: TimedPlan, from: string, to: string): CalendarEvent | null {
  if (!plan.planned_start_at || !Number.isFinite(Date.parse(plan.planned_start_at))) return null
  const start = toCalendarWallTime(plan.planned_start_at, 'Europe/Madrid')
  const knownEnd =
    plan.planned_end_at && Number.isFinite(Date.parse(plan.planned_end_at))
      ? toCalendarWallTime(plan.planned_end_at, 'Europe/Madrid')
      : null
  const hasDuration = knownEnd && knownEnd > start
  // A point needs one visual minute to place it on the grid, not a scheduled end.
  // These events cannot be moved, resized, saved or considered in visit conflict checks.
  const end = hasDuration ? knownEnd : new Date(start.valueOf() + 60_000)
  const rangeStart = atCalendarMinutes(calendarDate(from), 0)
  const rangeEnd = atCalendarMinutes(calendarDate(moveDays(to, 1)), 0)
  if (end <= rangeStart || start >= rangeEnd) return null
  const atInstant = !hasDuration
  return {
    id: 'work-plan:' + plan.id,
    title: atInstant
      ? `${plan.title} · ${knownEnd ? 'Inicio y fin coinciden' : 'Sin hora de fin'}`
      : plan.title,
    start,
    end,
    startOnly: atInstant,
    editable: false,
    resizable: false,
    tone: 'muted',
    description: atInstant ? 'Inicio previsto del trabajo' : 'Horario previsto del trabajo',
  }
}
