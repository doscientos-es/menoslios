import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { refreshWorkPlanningQueries } from './work-planning-queries'

describe('refreshWorkPlanningQueries', () => {
  it('refreshes the saved order, linked project and both calendar layers for that tenant', async () => {
    const client = new QueryClient()
    const affected = [
      ['work-order', 'office-a', 'work-1'],
      ['work-orders', 'office-a', { page: 1 }],
      ['project', 'office-a', 'estimate-1'],
      ['projects', 'office-a', { page: 1 }],
      ['work-plans-all-day', 'office-a', '2026-12-01', '2026-12-31'],
      ['work-plans-timed', 'office-a', 'user-1', '2026-12-01', '2026-12-31'],
    ]
    const unaffected = [
      ['project', 'office-a', 'estimate-2'],
      ['project', 'office-b', 'estimate-1'],
      ['work-order', 'office-b', 'work-1'],
      ['work-plans-all-day', 'office-b', '2026-12-01', '2026-12-31'],
      ['work-plans-timed', 'office-b', 'user-2', '2026-12-01', '2026-12-31'],
    ]
    for (const key of [...affected, ...unaffected]) client.setQueryData(key, 'fixture')

    await refreshWorkPlanningQueries(client, 'office-a', 'work-1', 'estimate-1')

    expect(affected.every((key) => client.getQueryState(key)?.isInvalidated)).toBe(true)
    expect(unaffected.some((key) => client.getQueryState(key)?.isInvalidated)).toBe(false)
  })
})
