import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listProjectCalendarVisits } from './project-calendar-repository'

const fixture = vi.hoisted(() => {
  const builder = {
    select: vi.fn(),
    eq: vi.fn(),
    lt: vi.fn(),
    gt: vi.fn(),
    order: vi.fn(),
    range: vi.fn(),
    abortSignal: vi.fn(),
  }
  return { builder, from: vi.fn() }
})

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ from: fixture.from }),
}))

describe('project calendar repository', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fixture.from.mockReturnValue(fixture.builder)
    const { select, eq, lt, gt, order, range } = fixture.builder
    for (const method of [select, eq, lt, gt, order, range]) method.mockReturnValue(fixture.builder)
    fixture.builder.abortSignal.mockResolvedValue({ data: [], error: null })
  })

  it.each([
    ['work', 'work_order_id'],
    ['contract', 'contract_id'],
  ] as const)('scopes %s visits to the linked id and tenant on the query', async (kind, column) => {
    const signal = new AbortController().signal
    await listProjectCalendarVisits(
      'tenant',
      { kind, id: 'only-this-project' },
      '2026-12-01',
      '2026-12-31',
      signal,
    )
    expect(fixture.from).toHaveBeenCalledWith('service_visits')
    expect(fixture.builder.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      [column, 'only-this-project'],
    ])
    expect(fixture.builder.lt).toHaveBeenCalledWith('scheduled_start_at', '2027-01-02T00:00:00Z')
    expect(fixture.builder.gt).toHaveBeenCalledWith('scheduled_end_at', '2026-11-30T00:00:00Z')
    expect(fixture.builder.abortSignal).toHaveBeenCalledWith(signal)
  })
})
