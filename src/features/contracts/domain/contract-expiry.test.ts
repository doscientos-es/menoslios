import { describe, expect, it } from 'vitest'

import { todayInMadrid } from '@/shared/lib/date-range'

import {
  contractExpiryLabel,
  contractExpiryWindow,
  isContractExpiryFilter,
} from './contract-expiry'

describe('contract expiry uses civil days, independent of device time zone', () => {
  it('includes today and the last day across month, year and daylight-saving boundaries', () => {
    const day = todayInMadrid(new Date('2026-10-24T22:30:00Z'))
    expect(day).toBe('2026-10-25')
    expect(contractExpiryWindow('30', day)).toEqual({
      kind: 'upcoming',
      from: '2026-10-25',
      until: '2026-11-24',
    })
    expect(contractExpiryWindow('60', '2027-12-31')).toEqual({
      kind: 'upcoming',
      from: '2027-12-31',
      until: '2028-02-29',
    })
    expect(contractExpiryLabel('2026-10-25', day)).toBe('Termina hoy')
    expect(contractExpiryLabel('2026-10-24', day)).toBe('Fecha de fin pasada')
    expect(contractExpiryLabel('2026-10-26', day)).toBe('Fecha de fin')
  })

  it('separates past dates, missing dates and the unrestricted list', () => {
    expect(contractExpiryWindow('expired', '2026-10-25')).toEqual({
      kind: 'expired',
      before: '2026-10-25',
    })
    expect(contractExpiryWindow('indefinite', '2026-10-25')).toEqual({ kind: 'indefinite' })
    expect(contractExpiryWindow('all', '2026-10-25')).toBeUndefined()
    expect(isContractExpiryFilter('30')).toBe(true)
    expect(isContractExpiryFilter('31')).toBe(false)
  })
})
