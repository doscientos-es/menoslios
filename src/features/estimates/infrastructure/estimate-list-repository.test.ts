import { beforeEach, describe, expect, it, vi } from 'vitest'

import { countEstimates, listEstimates } from './estimate-list-repository'

const { query, from } = vi.hoisted(() => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    lt: vi.fn(),
    or: vi.fn(),
    ilike: vi.fn(),
    order: vi.fn(),
    range: vi.fn(),
  }
  return { query, from: vi.fn() }
})

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ from }),
}))

beforeEach(() => {
  vi.resetAllMocks()
  from.mockReturnValue(query)
  for (const method of ['select', 'eq', 'lt', 'ilike', 'or', 'order'] as const)
    query[method].mockReturnValue(query)
  query.range.mockResolvedValue({
    data: [
      {
        id: 'estimate-1',
        tenant_id: 'tenant',
        status: 'sent',
        document_sections: [],
        estimate_lines: [],
        estimate_milestones: [],
      },
    ],
    count: 27,
    error: null,
  })
})

describe('estimate list repository', () => {
  it('filters by tenant, follow-up, purpose and search before stable server pagination', async () => {
    const result = await listEstimates('tenant', {
      page: 2,
      pageSize: 25,
      purpose: 'work',
      followUp: 'fecha-pasada',
      today: '2026-11-29',
      query: 'Mantenimiento',
    })

    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['conversion_destination', 'work'],
      ['status', 'sent'],
    ])
    expect(query.lt).toHaveBeenCalledWith('valid_until', '2026-11-29')
    expect(query.ilike).toHaveBeenCalledWith('client_match.name', '%Mantenimiento%')
    expect(query.or).toHaveBeenCalledWith(
      'number.ilike."%Mantenimiento%",title.ilike."%Mantenimiento%",client_match.not.is.null',
    )
    expect(query.order.mock.calls).toEqual([
      ['valid_until', { ascending: true, nullsFirst: false }],
      ['id', { ascending: true }],
    ])
    expect(query.range).toHaveBeenCalledWith(50, 74)
    expect(result).toMatchObject({ count: 27, pageSize: 25, items: [{ id: 'estimate-1' }] })
  })

  it('returns query failures instead of silently showing an empty page', async () => {
    query.range.mockResolvedValue({ error: { message: 'Offline' } })
    await expect(listEstimates('tenant', { page: 0, pageSize: 10 })).rejects.toThrow('Offline')
  })

  it('counts from a lightweight id-only query and includes status-label matches', async () => {
    await countEstimates('tenant', { query: 'acept' })
    expect(query.select).toHaveBeenCalledWith('id,client_match:clients()', { count: 'exact' })
    expect(query.range).toHaveBeenCalledWith(0, 0)
    expect(query.or).toHaveBeenCalledWith(
      'number.ilike."%acept%",title.ilike."%acept%",client_match.not.is.null,status.eq.accepted',
    )
  })
})
