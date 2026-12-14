import { describe, expect, it } from 'vitest'

import { plansWithoutVisit, timedPlanEvent } from './global-calendar-work'

const startOnly = {
  id: 'one',
  title: 'Montaje',
  planned_start_at: '2026-12-17T09:30:00Z',
  planned_end_at: null,
}

describe('global calendar work order projection', () => {
  it('keeps bounded real times when both dates are known', () => {
    const plan = { ...startOnly, planned_end_at: '2026-12-17T11:00:00Z' }
    expect(timedPlanEvent(plan, '2026-12-17', '2026-12-17')).toMatchObject({
      start: new Date(2026, 11, 17, 10, 30),
      end: new Date(2026, 11, 17, 12, 0),
      title: 'Montaje',
      editable: false,
    })
    expect(timedPlanEvent(plan, '2026-12-18', '2026-12-18')).toBeNull()
  })

  it('marks a start-only point rather than describing its visual slot as work duration', () => {
    expect(timedPlanEvent(startOnly, '2026-12-17', '2026-12-17')).toMatchObject({
      title: 'Montaje · Sin hora de fin',
      description: 'Inicio previsto del trabajo',
      editable: false,
      resizable: false,
    })
  })

  it('requires an exact linked work ID with a real, non-cancelled visit to suppress an order', () => {
    const orders = [startOnly, { ...startOnly, id: 'two' }, { ...startOnly, id: 'three' }]
    expect(
      plansWithoutVisit(orders, [
        { work_order_id: 'one', status: 'completed' },
        { work_order_id: 'two', status: 'canceled' },
        { work_order_id: null, status: 'scheduled' },
      ]).map(({ id }) => id),
    ).toEqual(['two', 'three'])
  })
})
