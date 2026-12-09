import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  listServiceContracts,
  loadFilteredContractTotal,
  transitionServiceContract,
} from './contract-repository'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  neq: vi.fn(),
  gte: vi.fn(),
  lte: vi.fn(),
  lt: vi.fn(),
  is: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  rpc: vi.fn(),
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ from: mocks.from, rpc: mocks.rpc }),
}))

describe('contract activity persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const query = {
      select: mocks.select,
      eq: mocks.eq,
      neq: mocks.neq,
      gte: mocks.gte,
      lte: mocks.lte,
      lt: mocks.lt,
      is: mocks.is,
      order: mocks.order,
      range: mocks.range,
    }
    for (const method of [
      mocks.from,
      mocks.select,
      mocks.eq,
      mocks.neq,
      mocks.gte,
      mocks.lte,
      mocks.lt,
      mocks.is,
      mocks.order,
    ]) {
      method.mockReturnValue(query)
    }
    mocks.range.mockResolvedValue({ data: [{ id: 'contract-1' }], count: 21, error: null })
    mocks.rpc.mockResolvedValue({ data: [], error: null })
  })

  it('keeps the default list unfiltered and scopes pagination and count to the tenant', async () => {
    expect(await listServiceContracts('tenant-1', 1)).toEqual({
      items: [{ id: 'contract-1', next_collection: null }],
      count: 21,
      pageSize: 20,
    })
    expect(mocks.from).toHaveBeenCalledWith('service_contracts')
    expect(mocks.select).toHaveBeenCalledWith(expect.any(String), { count: 'exact' })
    expect(mocks.eq).toHaveBeenCalledExactlyOnceWith('tenant_id', 'tenant-1')
    expect(mocks.neq).not.toHaveBeenCalled()
    expect(mocks.range).toHaveBeenCalledWith(20, 39)
  })

  it('filters active contracts on the server before paginating', async () => {
    await listServiceContracts('tenant-1', 0, 'active')
    expect(mocks.eq).toHaveBeenCalledWith('status', 'active')
    expect(mocks.neq).not.toHaveBeenCalled()
    expect(mocks.eq.mock.invocationCallOrder.at(-1)).toBeLessThan(
      mocks.range.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('includes every non-active lifecycle state in the inactive filter', async () => {
    await listServiceContracts('tenant-1', 0, 'inactive')
    expect(mocks.neq).toHaveBeenCalledWith('status', 'active')
    expect(mocks.neq.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.range.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('applies both inclusive expiry bounds with status and tenant before server pagination', async () => {
    await listServiceContracts('tenant-1', 1, 'active', {
      kind: 'upcoming',
      from: '2026-12-01',
      until: '2026-12-31',
    })
    expect(mocks.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant-1'],
      ['status', 'active'],
    ])
    expect(mocks.gte).toHaveBeenCalledExactlyOnceWith('ends_on', '2026-12-01')
    expect(mocks.lte).toHaveBeenCalledExactlyOnceWith('ends_on', '2026-12-31')
    expect(mocks.order.mock.calls).toEqual([
      ['ends_on', { ascending: true }],
      ['created_at', { ascending: false }],
      ['id', { ascending: true }],
    ])
    expect(mocks.lte.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.range.mock.invocationCallOrder[0] ?? 0,
    )
    expect(mocks.range).toHaveBeenCalledExactlyOnceWith(20, 39)
  })

  it('keeps ended contracts and contracts without an end date distinct', async () => {
    await listServiceContracts('tenant-1', 0, 'all', { kind: 'expired', before: '2026-12-01' })
    expect(mocks.lt).toHaveBeenCalledExactlyOnceWith('ends_on', '2026-12-01')
    expect(mocks.order).toHaveBeenNthCalledWith(1, 'ends_on', { ascending: false })
    expect(mocks.is).not.toHaveBeenCalled()
    await listServiceContracts('tenant-1', 0, 'all', { kind: 'indefinite' })
    expect(mocks.is).toHaveBeenCalledExactlyOnceWith('ends_on', null)
    expect(mocks.lt).toHaveBeenCalledTimes(1)
  })

  it('propagates list errors instead of presenting an empty result', async () => {
    mocks.range.mockResolvedValue({ data: null, count: null, error: { message: 'Sin conexión' } })
    await expect(listServiceContracts('tenant-1', 0, 'active')).rejects.toThrow('Sin conexión')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('loads collection dates once for the page and associates them by contract id', async () => {
    mocks.range.mockResolvedValue({
      data: [{ id: 'contract-1' }, { id: 'contract-2' }, { id: 'contract-3' }],
      count: 43,
      error: null,
    })
    const collection = { due_on: '2026-12-15', source: 'invoice', is_overdue: false }
    mocks.rpc.mockResolvedValue({
      data: [{ contract_id: 'contract-2', ...collection }],
      error: null,
    })
    const result = await listServiceContracts('tenant-1', 1)
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('list_contract_next_collections', {
      p_tenant_id: 'tenant-1',
      p_contract_ids: ['contract-1', 'contract-2', 'contract-3'],
    })
    expect(result.items).toEqual([
      { id: 'contract-1', next_collection: null },
      { id: 'contract-2', next_collection: collection },
      { id: 'contract-3', next_collection: null },
    ])
    expect(result.count).toBe(43)
  })

  it('skips the collection lookup on an empty page', async () => {
    mocks.range.mockResolvedValue({ data: [], count: 0, error: null })
    expect((await listServiceContracts('tenant-1', 0)).items).toEqual([])
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('does not disguise collection lookup failures as unscheduled payments', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Cobros no disponibles' } })
    await expect(listServiceContracts('tenant-1', 0)).rejects.toThrow('Cobros no disponibles')
  })

  it('preserves version, operation identity and audit reason when deactivating', async () => {
    const input = {
      tenantId: 'tenant-1',
      contractId: 'contract-1',
      expectedUpdatedAt: 'version-1',
      nextStatus: 'paused' as const,
      reason: '  Fin de temporada  ',
      operationId: 'operation-1',
    }
    mocks.rpc.mockResolvedValue({ error: null })
    await transitionServiceContract(input)
    expect(mocks.rpc).toHaveBeenCalledWith('transition_service_contract', {
      p_tenant_id: 'tenant-1',
      p_contract_id: 'contract-1',
      p_expected_updated_at: 'version-1',
      p_next_status: 'paused',
      p_reason: 'Fin de temporada',
      p_operation_id: 'operation-1',
    })
    mocks.rpc.mockResolvedValue({ error: { message: 'Recarga la ficha' } })
    await expect(transitionServiceContract(input)).rejects.toThrow('Recarga la ficha')
  })
})

describe('filtered contract total', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const query = {
      select: mocks.select,
      eq: mocks.eq,
      neq: mocks.neq,
      gte: mocks.gte,
      lte: mocks.lte,
      lt: mocks.lt,
      is: mocks.is,
      order: mocks.order,
      range: mocks.range,
    }
    for (const method of [
      mocks.from,
      mocks.select,
      mocks.eq,
      mocks.neq,
      mocks.gte,
      mocks.lte,
      mocks.lt,
      mocks.is,
      mocks.order,
    ]) {
      method.mockReturnValue(query)
    }
    mocks.range.mockResolvedValue({ data: [], error: null })
  })

  it('sums price_cents across every page with the same filters as the list', async () => {
    mocks.range
      .mockResolvedValueOnce({
        data: [{ price_cents: 10000 }, { price_cents: 2500 }],
        error: null,
      })
      .mockResolvedValue({ data: [], error: null })
    expect(
      await loadFilteredContractTotal('tenant-1', 'active', {
        kind: 'upcoming',
        from: '2026-12-01',
        until: '2026-12-31',
      }),
    ).toBe(12500)
    expect(mocks.from).toHaveBeenCalledWith('service_contracts')
    expect(mocks.select).toHaveBeenCalledWith('price_cents', undefined)
    // The totals query rebuilds the filter once per fetched page.
    expect(mocks.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant-1'],
      ['status', 'active'],
      ['tenant_id', 'tenant-1'],
      ['status', 'active'],
    ])
    // The totals query rebuilds the filter once per fetched page.
    expect(mocks.gte).toHaveBeenCalledTimes(2)
    expect(mocks.gte).toHaveBeenCalledWith('ends_on', '2026-12-01')
    expect(mocks.lte).toHaveBeenCalledTimes(2)
    expect(mocks.lte).toHaveBeenCalledWith('ends_on', '2026-12-31')
    expect(mocks.order).toHaveBeenCalledWith('id', { ascending: true })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('returns zero when no contract matches the filters', async () => {
    expect(await loadFilteredContractTotal('tenant-1')).toBe(0)
    expect(mocks.eq).toHaveBeenCalledExactlyOnceWith('tenant_id', 'tenant-1')
    expect(mocks.neq).not.toHaveBeenCalled()
  })
})
