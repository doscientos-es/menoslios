import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import { loadPaymentCalendar, loadScheduledPaymentsForPeriod } from './payment-calendar-repository'

describe('payment calendar repository', () => {
  it('reads all pages for the requested tenant instead of silently truncating forecasts', async () => {
    const rows = Array.from({ length: 501 }, (_, index) => ({
      id: `payment-${String(index).padStart(4, '0')}`,
      tenant_id: 'tenant-a',
    }))
    rows.push({ id: 'payment-other', tenant_id: 'tenant-b' })
    const filterCash = vi.fn()
    const from = vi.fn((table: string) => {
      let tenant = ''
      let cursor = ''
      const query = {
        select: () => query,
        eq: (_column: string, value: string) => {
          tenant = value
          return query
        },
        not: () => query,
        in: (column: string, values: string[]) => {
          filterCash(table, column, values, tenant)
          return query
        },
        order: () => query,
        limit: () => query,
        gt: (_column: string, value: string) => {
          cursor = value
          return query
        },
        // eslint-disable-next-line unicorn/no-thenable -- Supabase query builders are thenables.
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({
            data:
              table !== 'scheduled_payments'
                ? []
                : rows.filter((row) => row.tenant_id === tenant && row.id > cursor).slice(0, 500),
            error: null,
          }).then(resolve),
      }
      return query
    })
    const result = await loadPaymentCalendar('tenant-a', { from } as unknown as SupabaseClient)
    expect(filterCash).toHaveBeenCalledExactlyOnceWith(
      'active_supplier_balance_movements',
      'kind',
      ['advance', 'refund'],
      'tenant-a',
    )
    expect(result.payments).toHaveLength(501)
    expect(result.payments.at(-1)?.id).toBe('payment-0500')
    expect(from.mock.calls.filter(([table]) => table === 'scheduled_payments')).toHaveLength(2)
  })
})

describe('global calendar payment boundaries', () => {
  it('reads only non-cancelled schedules in the selected tenant and civil-date window', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      lte: vi.fn().mockReturnThis(),
      neq: vi.fn().mockResolvedValue({ data: [], error: null }),
    }
    const from = vi.fn().mockReturnValue(query)
    const db = { from } as unknown as SupabaseClient
    await expect(
      loadScheduledPaymentsForPeriod('tenant-a', '2026-12-01', '2026-12-31', db),
    ).resolves.toEqual([])
    expect(from).toHaveBeenCalledExactlyOnceWith('scheduled_payments')
    expect(query.eq).toHaveBeenCalledExactlyOnceWith('tenant_id', 'tenant-a')
    expect(query.gte).toHaveBeenCalledExactlyOnceWith('due_date', '2026-12-01')
    expect(query.lte).toHaveBeenCalledExactlyOnceWith('due_date', '2026-12-31')
    expect(query.neq).toHaveBeenCalledExactlyOnceWith('status', 'cancelled')
    await expect(
      loadScheduledPaymentsForPeriod('tenant-a', '2026-12-01', '2027-02-01', db),
    ).rejects.toThrow('periodo')
    expect(from).toHaveBeenCalledTimes(1)
  })
})
