import { describe, expect, it } from 'vitest'

import { monthDateRange, todayInMadrid } from './date-range'

describe('rangos de fechas locales', () => {
  it('uses the Madrid day when the UTC date has not changed yet', () => {
    expect(todayInMadrid(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01')
    expect(todayInMadrid(new Date('2026-07-31T22:30:00Z'))).toBe('2026-08-01')
  })

  it.each([
    ['2028-02-29', '2028-02-01', '2028-02-29'],
    ['2027-02-28', '2027-02-01', '2027-02-28'],
    ['2026-12-15', '2026-12-01', '2026-12-31'],
  ])('keeps the bounds of %s inside that month', (value, from, to) => {
    expect(monthDateRange(value)).toEqual({ from, to })
  })
})
