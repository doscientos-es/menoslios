import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  countInvoices,
  listInvoices,
  listInvoicesForExport,
  loadFilteredInvoiceTotal,
} from './invoice-list-repository'

const { query, from } = vi.hoisted(() => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    neq: vi.fn(),
    gt: vi.fn(),
    lt: vi.fn(),
    gte: vi.fn(),
    lte: vi.fn(),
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
  for (const method of [
    'select',
    'eq',
    'neq',
    'gt',
    'lt',
    'gte',
    'lte',
    'ilike',
    'or',
    'order',
  ] as const)
    query[method].mockReturnValue(query)
  query.range.mockResolvedValue({ data: [], count: 27, error: null })
})

describe('invoice list repository', () => {
  it('filters and orders on the server before fetching the requested page', async () => {
    await listInvoices('tenant', {
      page: 2,
      pageSize: 25,
      collection: 'vencidas',
      status: 'all',
      clientId: 'client-1',
      query: 'F-2026',
      today: '2026-11-29',
      issuePeriod: { desde: '2026-01-01', hasta: '2026-03-31' },
    })

    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['client_id', 'client-1'],
    ])
    expect(query.gt).toHaveBeenCalledWith('outstanding_cents', 0)
    expect(query.lt).toHaveBeenCalledWith('due_date', '2026-11-29')
    expect(query.gte).toHaveBeenCalledWith('issued_at', '2026-01-01')
    expect(query.lte).toHaveBeenCalledWith('issued_at', '2026-03-31')
    expect(query.select).toHaveBeenCalledWith(
      '*,clients(name),estimates(number),client_match:clients(),estimate_match:estimates()',
      { count: 'exact' },
    )
    expect(query.ilike.mock.calls).toEqual([
      ['client_match.name', '%F-2026%'],
      ['estimate_match.number', '%F-2026%'],
    ])
    expect(query.or).toHaveBeenCalledWith(
      'number.ilike."%F-2026%",concept.ilike."%F-2026%",client_match.not.is.null,estimate_match.not.is.null',
    )
    expect(query.order.mock.calls).toEqual([
      ['due_date', { ascending: true }],
      ['id', { ascending: false }],
    ])
    expect(query.range).toHaveBeenCalledWith(50, 74)
  })

  it('returns the exact filtered count and reports query failures', async () => {
    query.range.mockResolvedValueOnce({ data: [], count: 27, error: null })
    await expect(
      listInvoices('tenant', {
        page: 0,
        pageSize: 10,
        collection: 'todas',
        status: 'all',
        clientId: 'all',
        query: '',
        today: '2026-11-29',
      }),
    ).resolves.toMatchObject({ count: 27, items: [] })

    query.range.mockResolvedValueOnce({ error: { message: 'Offline' } })
    await expect(
      listInvoices('tenant', {
        page: 0,
        pageSize: 10,
        collection: 'todas',
        status: 'all',
        clientId: 'all',
        query: '',
        today: '2026-11-29',
      }),
    ).rejects.toThrow('Offline')
  })

  it('uses the same search and period filters for CSV and all pages of the total', async () => {
    const filters = {
      collection: 'pendientes',
      status: 'all',
      clientId: 'client-1',
      query: 'Taller, Mar',
      today: '2026-11-29',
      issuePeriod: { desde: '2026-01-01', hasta: '2026-03-31' },
    } as const
    const rows = [
      { id: 'a', total_cents: 23141, paid_cents: 0 },
      { id: 'b', total_cents: 15000, paid_cents: 8141 },
    ]
    for (let i = 0; i < 2; i++) {
      query.range
        .mockResolvedValueOnce({ data: rows.slice(0, 1), error: null })
        .mockResolvedValueOnce({ data: rows.slice(1), error: null })
        .mockResolvedValueOnce({ data: [], error: null })
    }
    const csvRows = await listInvoicesForExport('tenant', filters)
    await expect(loadFilteredInvoiceTotal('tenant', filters)).resolves.toBe(30000)
    expect(csvRows.map((row) => row.id)).toEqual(['a', 'b'])
    expect(query.range.mock.calls).toEqual([
      [0, 499],
      [1, 500],
      [2, 501],
      [0, 499],
      [1, 500],
      [2, 501],
    ])
    for (const method of ['eq', 'gt', 'gte', 'lte', 'ilike', 'or'] as const) {
      const calls = query[method].mock.calls
      expect(calls.length).toBeGreaterThan(0)
      expect(calls.slice(0, calls.length / 2)).toEqual(calls.slice(calls.length / 2))
    }
  })

  it('uses an id-only query for unfiltered totals', async () => {
    await expect(
      countInvoices('tenant', {
        collection: 'todas',
        status: 'all',
        clientId: 'all',
        query: '',
        today: '2026-11-29',
      }),
    ).resolves.toBe(27)
    expect(query.select).toHaveBeenCalledWith('id', {
      count: 'exact',
    })
    expect(query.range).toHaveBeenCalledWith(0, 0)
  })
})
