import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadWorkTargetOptions } from './work-order-repository'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  in: vi.fn(),
  order: vi.fn(),
  maybeSingle: vi.fn(),
  insert: vi.fn(),
  single: vi.fn(),
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ from: mocks.from }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  const query = {
    select: mocks.select,
    eq: mocks.eq,
    in: mocks.in,
    order: mocks.order,
    maybeSingle: mocks.maybeSingle,
    insert: mocks.insert,
    single: mocks.single,
  }
  mocks.from.mockReturnValue(query)
  mocks.select.mockReturnValue(query)
  mocks.eq.mockReturnValue(query)
  mocks.in.mockReturnValue(query)
  mocks.maybeSingle.mockReturnValue(query)
  mocks.insert.mockReturnValue(query)
  mocks.single.mockReturnValue(query)
})

describe('work centre options', () => {
  it('loads active centres for the client without an assets query', async () => {
    const locations = [
      { id: 'centre', name: 'Office', address: 'Test street', timezone: 'Europe/Madrid' },
    ]
    mocks.order.mockResolvedValue({ data: locations, error: null })
    await expect(loadWorkTargetOptions('tenant', 'client')).resolves.toEqual({ locations })
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith('service_locations')
    expect(mocks.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['client_id', 'client'],
      ['active', true],
    ])
    expect(mocks.in).toHaveBeenCalledExactlyOnceWith('kind', ['service', 'both'])
  })

  it('returns an empty centre list without inventing a target', async () => {
    mocks.order.mockResolvedValueOnce({ data: null, error: null })
    mocks.maybeSingle.mockResolvedValue({ data: { address: '' }, error: null })
    await expect(loadWorkTargetOptions('tenant', 'client')).resolves.toEqual({ locations: [] })
  })

  it('creates the primary service centre from the client address when none exists', async () => {
    const centre = {
      id: 'centre',
      name: 'Centro principal',
      address: 'Client street',
      timezone: 'Europe/Madrid',
    }
    mocks.order.mockResolvedValueOnce({ data: [], error: null })
    mocks.maybeSingle.mockResolvedValue({ data: { address: ' Client street ' }, error: null })
    mocks.single.mockResolvedValue({ data: centre, error: null })
    await expect(loadWorkTargetOptions('tenant', 'client')).resolves.toEqual({
      locations: [centre],
    })
    expect(mocks.from).toHaveBeenNthCalledWith(2, 'clients')
    expect(mocks.insert).toHaveBeenCalledExactlyOnceWith({
      tenant_id: 'tenant',
      client_id: 'client',
      name: 'Centro principal',
      kind: 'service',
      address: 'Client street',
    })
  })

  it('propagates centre lookup failures', async () => {
    mocks.order.mockResolvedValueOnce({ data: null, error: { message: 'Sin conexión' } })
    await expect(loadWorkTargetOptions('tenant', 'client')).rejects.toThrow('Sin conexión')
  })
})
