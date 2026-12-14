import { describe, expect, it } from 'vitest'

import { calendarDate, dateValue } from '@/shared/lib/date-range'
import { calendarTime, eventIntersectsDay } from '@/shared/lib/event-calendar'

import {
  projectPlannedPeriod,
  projectPlanningScope,
  projectVisitCalendarItem,
} from './project-planning'

describe('project planning', () => {
  it('uses the linked destination only, never an unrelated or client-wide scope', () => {
    const ids = { workOrderId: 'work', contractId: 'contract' }
    expect(projectPlanningScope({ ...ids, destination: 'work' })).toEqual({
      kind: 'work',
      id: 'work',
    })
    expect(projectPlanningScope({ ...ids, destination: 'contract' })).toEqual({
      kind: 'contract',
      id: 'contract',
    })
    expect(projectPlanningScope({ ...ids, destination: null })).toBeNull()
    expect(projectPlanningScope({ ...ids, destination: 'work', workOrderId: null })).toBeNull()
  })

  it('renders the whole planning range without treating it as a visit', () => {
    const plan = projectPlannedPeriod('2026-03-29T00:00:00Z', '2026-03-30T00:00:00Z')
    if (!plan) throw new Error('Expected plan')
    expect(plan).toMatchObject({ title: 'Periodo previsto', allDay: true })
    expect(dateValue(plan.start)).toBe('2026-03-29')
    expect(dateValue(plan.end)).toBe('2026-03-31')
    expect(eventIntersectsDay(plan, calendarDate('2026-03-30'))).toBe(true)
    expect(eventIntersectsDay(plan, calendarDate('2026-03-31'))).toBe(false)
    expect(projectPlannedPeriod(null, null)).toBeNull()
    expect(projectPlannedPeriod(null, '2026-03-30T00:00:00Z')?.title).toBe('Fin previsto')
  })

  it('uses the visit time zone and shows its actual scheduled time', () => {
    const item = projectVisitCalendarItem({
      id: 'visit',
      title: 'Visita de control',
      status: 'completed',
      startAt: '2026-07-14T08:30:00Z',
      endAt: '2026-07-14T09:30:00Z',
      timezone: 'Europe/Madrid',
      location: null,
    })
    expect(item.description).toBe('Completada')
    expect(item.allDay).not.toBe(true)
    expect(calendarTime(item.start)).toBe('10:30')
    expect(calendarTime(item.end)).toBe('11:30')
  })
})
