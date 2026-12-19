import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getRecordedExpensePaymentDate, listLedgerEntries } from './ledger-list-repository'

const { query, from } = vi.hoisted(() => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    gte: vi.fn(),
    lte: vi.fn(),
    lt: vi.fn(),
    or: vi.fn(),
    order: vi.fn(),
    range: vi.fn(),
    maybeSingle: vi.fn(),
  }
  return { query, from: vi.fn() }
})

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ from }),
}))

beforeEach(() => {
  vi.resetAllMocks()
  from.mockReturnValue(query)
  for (const method of ['select', 'eq', 'gte', 'lte', 'lt', 'or', 'order'] as const)
    query[method].mockReturnValue(query)
  query.range.mockResolvedValue({
    data: [
      {
        id: 'entry-1',
        tenant_id: 'tenant',
        kind: 'expense',
        entry_date: '2026-11-04',
        concept: 'Material',
        category: 'Obra',
        amount_cents: 1210,
        vat_rate: 21,
        estimate_id: null,
        milestone_id: null,
      },
    ],
    count: 31,
    error: null,
  })
})

describe('ledger list repository', () => {
  it('filters dates, category and counterparty before pagination', async () => {
    await listLedgerEntries('tenant', {
      page: 0,
      pageSize: 10,
      month: '',
      kind: 'expense',
      query: '',
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
      category: 'Material',
      counterparty: 'Proveedor',
    })
    expect(query.gte).toHaveBeenCalledWith('entry_date', '2026-01-01')
    expect(query.lte).toHaveBeenCalledWith('entry_date', '2026-03-31')
    expect(query.eq).toHaveBeenCalledWith('category', 'Material')
    expect(query.eq).toHaveBeenCalledWith('counterparty_name', 'Proveedor')
    expect(query.range).toHaveBeenCalledWith(0, 9)
  })
  it('applies tenant, month, kind and text filters before stable server pagination', async () => {
    const result = await listLedgerEntries('tenant', {
      page: 1,
      pageSize: 25,
      month: '2026-11',
      kind: 'expense',
      query: 'Material',
    })

    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['kind', 'expense'],
    ])
    expect(query.gte).toHaveBeenCalledWith('entry_date', '2026-11-01')
    expect(query.lt).toHaveBeenCalledWith('entry_date', '2026-12-01')
    expect(query.or).toHaveBeenCalledWith(
      'concept.ilike."%Material%",category.ilike."%Material%",kind.ilike."%Material%",counterparty_name.ilike."%Material%",counterparty_tax_id.ilike."%Material%",document_number.ilike."%Material%"',
    )
    expect(query.order.mock.calls).toEqual([
      ['entry_date', { ascending: false }],
      ['id', { ascending: false }],
    ])
    expect(query.range).toHaveBeenCalledWith(25, 49)
    expect(result).toMatchObject({ count: 31, items: [{ id: 'entry-1', amountCents: 1210 }] })
  })

  it('does not silently render an empty page when the database query fails', async () => {
    query.range.mockResolvedValue({ error: { message: 'Offline' } })
    await expect(
      listLedgerEntries('tenant', {
        page: 0,
        pageSize: 10,
        month: '',
        kind: 'all',
        query: '',
      }),
    ).rejects.toThrow('Offline')
  })

  it('searches dates with date operators instead of applying text operators to date columns', async () => {
    await listLedgerEntries('tenant', {
      page: 0,
      pageSize: 10,
      month: '',
      kind: 'all',
      query: '2026-11-04',
    })
    expect(query.or).toHaveBeenCalledWith(
      'concept.ilike."%2026-11-04%",category.ilike."%2026-11-04%",kind.ilike."%2026-11-04%",counterparty_name.ilike."%2026-11-04%",counterparty_tax_id.ilike."%2026-11-04%",document_number.ilike."%2026-11-04%",entry_date.eq.2026-11-04',
    )
  })
})

describe('recorded expense payment date', () => {
  it('only reads the selected tenant’s settled scheduled payment', async () => {
    query.maybeSingle.mockResolvedValue({ data: { paid_on: '2027-01-01' }, error: null })
    await expect(getRecordedExpensePaymentDate('tenant', 'entry-1')).resolves.toBe('2027-01-01')
    expect(from).toHaveBeenCalledWith('scheduled_payments')
    expect(query.select).toHaveBeenCalledWith('paid_on')
    expect(query.eq.mock.calls).toEqual([
      ['tenant_id', 'tenant'],
      ['ledger_entry_id', 'entry-1'],
      ['status', 'paid'],
    ])
  })

  it('distinguishes no linked settlement from a failed lookup', async () => {
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: null })
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'Offline' } })
    await expect(getRecordedExpensePaymentDate('tenant', 'entry-1')).resolves.toBeNull()
    await expect(getRecordedExpensePaymentDate('tenant', 'entry-1')).rejects.toThrow(
      'No se pudo consultar la fecha de pago.',
    )
  })
})
