import { expect, it } from 'vitest'

import { validLedgerPaidOn } from './ledger-payment-date'

it('accepts a missing payment date, earlier dates and planned payments', () => {
  for (const date of ['', '2024-02-29', '2026-12-01', '2026-12-14', '2099-12-15'])
    expect(validLedgerPaidOn(date)).toBe(true)
})

it('rejects impossible calendar days and ambiguous input', () => {
  for (const date of [
    '10000-01-01',
    '2026-02-29',
    '2026-00-15',
    '0000-01-01',
    '2026-12-04T00:00:00Z',
    '14/12/2026',
  ])
    expect(validLedgerPaidOn(date)).toBe(false)
})
