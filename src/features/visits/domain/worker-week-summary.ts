import { moveDays } from '@/shared/lib/date-range'

import type { VisitSummary } from '../application/visit-actions'
import { localVisitDay } from './next-assigned-visit'

type WeekVisit = Pick<VisitSummary, 'id' | 'scheduled_start_at' | 'timezone' | 'status'>

export function workerWeekSummary(from: string, visits: readonly WeekVisit[]) {
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: moveDays(from, index),
    completed: 0,
    planned: 0,
  }))
  const byDate = new Map(days.map((day) => [day.date, day]))
  const counted = new Set<string>()
  for (const visit of visits) {
    const day = byDate.get(localVisitDay(visit))
    if (!day || counted.has(visit.id)) continue
    if (visit.status === 'completed') day.completed++
    else if (visit.status === 'scheduled' || visit.status === 'in_progress') day.planned++
    else continue
    counted.add(visit.id)
  }
  return {
    days,
    completed: days.reduce((total, day) => total + day.completed, 0),
    planned: days.reduce((total, day) => total + day.planned, 0),
  }
}
