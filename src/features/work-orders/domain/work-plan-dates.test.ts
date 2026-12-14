import { describe, expect, it } from 'vitest'

import { dateValue } from '@/shared/lib/date-range'

import { plannedWorkCalendarEvent, workPlanDates, writeWorkPlanDates } from './work-plan-dates'

const dec = '2026-12-31T00:00:00.000Z'
const jan = '2027-01-02T00:00:00.000Z'
const order = { id: 'one', title: 'Trabajo', planned_start_at: dec, planned_end_at: jan }

describe('work planning dates', () => {
  it('does not infer all day for a legacy midnight appointment', () => {
    expect(workPlanDates(order).allDay).toBe(false)
    expect(plannedWorkCalendarEvent(order)).toBeNull()
  })

  it('treats the final all-day date as inclusive, even across a year', () => {
    const allDay = { ...order, planned_all_day: true }
    expect(writeWorkPlanDates(workPlanDates(allDay))).toEqual({
      plannedStartAt: dec,
      plannedEndAt: jan,
      plannedAllDay: true,
    })
    const event = plannedWorkCalendarEvent(allDay)
    if (!event) throw new Error('Missing all-day event')
    expect(event.allDay).toBe(true)
    expect(dateValue(event.start)).toBe('2026-12-31')
    expect(dateValue(event.end)).toBe('2027-01-03')
    expect(event.start.getHours()).toBe(0)
    expect(event.end.getHours()).toBe(0)
  })

  it('does not add an end date to a start-only plan', () => {
    const oneDay = { ...order, planned_end_at: null, planned_all_day: true }
    expect(writeWorkPlanDates(workPlanDates(oneDay))).toMatchObject({ plannedEndAt: null })
    const event = plannedWorkCalendarEvent(oneDay)
    if (!event) throw new Error('Missing single-day event')
    expect(dateValue(event.end)).toBe('2027-01-01')
  })

  it('keeps absent planning empty and requires valid range bounds', () => {
    const empty = workPlanDates({ planned_start_at: null, planned_end_at: null })
    expect(writeWorkPlanDates(empty)).toMatchObject({ plannedStartAt: null, plannedAllDay: false })
    expect(writeWorkPlanDates({ ...empty, mode: 'range', start: '2026-12-31' })).toBe(
      'Selecciona la fecha de fin.',
    )
    expect(writeWorkPlanDates({ ...empty, start: '2026-02-31' })).toBe(
      'Selecciona la fecha de inicio.',
    )
  })
})
