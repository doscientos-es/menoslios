import { describe, expect, it } from 'vitest'

import { serverPaginationWithTotal } from './use-pagination'

describe('server pagination state', () => {
  it('resets to the first page when filters change before their count arrives', () => {
    expect(
      serverPaginationWithTotal(
        { page: 4, key: 'old-filter', pageSize: 10, total: 100 },
        'new-filter',
        27,
      ),
    ).toEqual({ page: 1, key: 'new-filter', pageSize: 10, total: 27 })
  })

  it('clamps the page when refreshed results shrink', () => {
    expect(
      serverPaginationWithTotal(
        { page: 4, key: 'same-filter', pageSize: 10, total: 100 },
        'same-filter',
        25,
      ),
    ).toEqual({ page: 3, key: 'same-filter', pageSize: 10, total: 25 })
  })

  it('normalizes invalid totals to zero', () => {
    expect(
      serverPaginationWithTotal(
        { page: 1, key: 'same-filter', pageSize: 10, total: 10 },
        'same-filter',
        -1,
      ).total,
    ).toBe(0)
  })
})
