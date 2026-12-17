import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  countWorkOrdersPendingScheduling,
  listAllDayWorkPlans,
  listTimedWorkPlans,
  listWorkOrders,
  loadWorkTargetOptions,
  updateWorkOrderPlan,
  type WorkOrder,
} from './work-order-repository'

const { rpc, query, from } = vi.hoisted(() => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    is: vi.fn(),
    in: vi.fn(),
    lte: vi.fn(),
    lt: vi.fn(),
    not: vi.fn(),
    or: vi.fn(),
    order: vi.fn(),
    range: vi.fn(),
  }
  return { rpc: vi.fn(), query, from: vi.fn() }
})

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ rpc, from }),
}))

beforeEach(() => {
  vi.resetAllMocks()
  from.mockReturnValue(query)
  for (const method of ['select', 'eq', 'is', 'in', 'lte', 'lt', 'not', 'or', 'order'] as const)
    query[method].mockReturnValue(query)
  query.range.mockResolvedValue({ data: [], count: 37, error: null })
  rpc.mockResolvedValue({ error: null })
})

describe('work filters at the database boundary', () => {
  it('applies tenant, team, status and pagination before reading an exact filtered count', async () => {
    const result = await listWorkOrders('tenant', 1, 20, { equipo: 'team', estado: 'scheduled' })
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['work_team_id', 'team'],
      ['status', 'scheduled'],
    ])
    expect(query.select).toHaveBeenCalledWith(expect.stringContaining('work_team_id'), {
      count: 'exact',
    })
    expect(query.order.mock.calls).toEqual([
      ['created_at', { ascending: false }],
      ['id', { ascending: false }],
    ])
    expect(query.range).toHaveBeenCalledWith(20, 39)
    expect(result.count).toBe(37)
  })

  it('uses SQL null semantics for unassigned work, not a literal team id', async () => {
    await listWorkOrders('tenant', 0, 20, { equipo: 'unassigned' })
    expect(query.is).toHaveBeenCalledWith('work_team_id', null)
    expect(query.eq.mock.calls).toEqual([['tenant_id', 'tenant']])
  })

  it('filters the work list to ready orders without a planned start date', async () => {
    await listWorkOrders('tenant', 0, 20, { estado: 'ready', sinProgramar: 'si' })
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['status', 'ready'],
    ])
    expect(query.is).toHaveBeenCalledWith('planned_start_at', null)
  })

  it('does not hide a failed read as an empty result', async () => {
    query.range.mockResolvedValue({ error: { message: 'Offline' } })
    await expect(listWorkOrders('tenant', 0)).rejects.toThrow('Offline')
  })

  it('counts only ready work without a planned start date', async () => {
    query.select.mockReturnValue(query)
    query.range.mockResolvedValue({ count: 3, error: null })

    await expect(countWorkOrdersPendingScheduling('tenant')).resolves.toBe(3)
    expect(query.select).toHaveBeenCalledWith('id', { count: 'exact', head: true })
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['status', 'ready'],
    ])
    expect(query.is).toHaveBeenCalledWith('planned_start_at', null)
    expect(query.range).toHaveBeenCalledWith(0, 0)
  })

  it('does not turn a failed pending-scheduling count into zero', async () => {
    query.select.mockReturnValue(query)
    query.range.mockResolvedValue({ error: { message: 'Offline' } })

    await expect(countWorkOrdersPendingScheduling('tenant')).rejects.toThrow('Offline')
  })
})

describe('read-only locations for a visit', () => {
  it('does not read the client address or create a centre when no location exists', async () => {
    query.order.mockResolvedValue({ data: [], error: null })
    await expect(
      loadWorkTargetOptions('tenant', 'client', { createPrimaryLocation: false }),
    ).resolves.toEqual({ locations: [] })
    expect(from).toHaveBeenCalledExactlyOnceWith('service_locations')
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['client_id', 'client'],
      ['active', true],
    ])
    expect(query.in).toHaveBeenCalledWith('kind', ['service', 'both'])
  })

  it('offers active service locations by their own name and address', async () => {
    const location = {
      id: 'existing',
      name: 'Almacén',
      address: 'Calle del Almacén',
      timezone: 'Europe/Madrid',
    }
    query.order.mockResolvedValue({ data: [location], error: null })
    await expect(
      loadWorkTargetOptions('tenant', 'client', { createPrimaryLocation: false }),
    ).resolves.toEqual({ locations: [location] })
    expect(from).toHaveBeenCalledExactlyOnceWith('service_locations')
  })
})

describe('atomic work planning', () => {
  it('sends the team, responsible person, dates and expected version in one command', async () => {
    await updateWorkOrderPlan({
      tenantId: 'tenant',
      workOrder: { id: 'work', updated_at: 'version' } as WorkOrder,
      responsibleUserId: 'person',
      workTeamId: 'team',
      plannedStartAt: null,
      plannedEndAt: null,
      description: '  Bring tools  ',
      operationId: 'retry-key',
    })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('plan_work_order_v2', {
      p_tenant_id: 'tenant',
      p_work_order_id: 'work',
      p_expected_updated_at: 'version',
      p_responsible_user_id: 'person',
      p_work_team_id: 'team',
      p_planned_start_at: null,
      p_planned_end_at: null,
      p_planned_all_day: false,
      p_description: 'Bring tools',
      p_operation_id: 'retry-key',
    })
  })
})

describe('calendar plans', () => {
  it('scopes timed plans by tenant, timed flag and the bounded local-date window before paging', async () => {
    await expect(listTimedWorkPlans('tenant', '2026-12-01', '2026-12-31')).resolves.toEqual([])
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['planned_all_day', false],
    ])
    expect(query.lt).toHaveBeenCalledWith('planned_start_at', '2027-01-02T00:00:00.000Z')
    expect(query.or).toHaveBeenCalledWith(expect.stringContaining('2026-11-30T00:00:00.000Z'))
    expect(query.range).toHaveBeenCalledWith(0, 99)
  })

  it('scopes all-day plans by tenant, overlapping civil dates and open status', async () => {
    await expect(listAllDayWorkPlans('tenant', '2026-12-01', '2026-12-31')).resolves.toEqual([])
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['planned_all_day', true],
    ])
    expect(query.not).toHaveBeenCalledWith('status', 'in', '(canceled,completed)')
    expect(query.lte).toHaveBeenCalledWith('planned_start_at', '2026-12-31T00:00:00.000Z')
    expect(query.or).toHaveBeenCalledWith(expect.stringContaining('2026-12-01T00:00:00.000Z'))
    expect(query.range).toHaveBeenCalledWith(0, 99)
  })
})
