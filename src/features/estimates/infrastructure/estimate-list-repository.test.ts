import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  countEstimates,
  listEstimates,
  loadFilteredEstimateTotal,
} from './estimate-list-repository'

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

  it('sums the computed totals of every filtered estimate', async () => {
    const row = (id: string, vatRate: number, lines: unknown[]) => ({
      id,
      tenant_id: 'tenant',
      status: 'sent',
      document_sections: [],
      vat_rate: vatRate,
      estimate_lines: lines,
      estimate_milestones: [],
    })
    query.range
      .mockResolvedValueOnce({
        data: [
          row('estimate-1', 21, [
            {
              id: 'line-1',
              kind: 'material',
              quantity: 2,
              unit_price_cents: 5000,
              discount_percent: 0,
              position: 0,
            },
          ]),
          row('estimate-2', 0, [
            {
              id: 'line-2',
              kind: 'labor',
              quantity: 1,
              unit_price_cents: 1000,
              discount_percent: 0,
              position: 0,
            },
          ]),
        ],
        error: null,
      })
      .mockResolvedValue({ data: [], error: null })
    // 2 × 5.000 € + 21% IVA = 12.100 €, plus 1.000 € without VAT.
    expect(await loadFilteredEstimateTotal('tenant', { status: 'sent' })).toBe(13100)
    expect(query.select).toHaveBeenCalledWith(
      '*,estimate_lines(*),estimate_milestones(*),clients(name)',
      { count: 'exact' },
    )
    expect(query.eq).toHaveBeenCalledWith('tenant_id', 'tenant')
    expect(query.eq).toHaveBeenCalledWith('status', 'sent')
    expect(query.order).toHaveBeenCalledWith('id', { ascending: true })
  })
})
