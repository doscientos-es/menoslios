import { describe, expect, it } from 'vitest'

import { matchServiceLocation } from './match-service-location'

const locations = [
  { id: 'north', address: 'Calle Mayor 12, Málaga' },
  { id: 'south', address: 'Avenida del Mar 4' },
]

describe('matchServiceLocation', () => {
  it('matches the published client address without asking for it again', () => {
    expect(matchServiceLocation(locations, '  calle mayor 12, Malaga ')).toBe('north')
  })

  it('chooses the sole available location when the address differs', () => {
    expect(
      matchServiceLocation([{ id: 'north', address: 'Calle Mayor 12, Málaga' }], 'Otra dirección'),
    ).toBe('north')
  })

  it('does not guess when multiple locations are available', () => {
    expect(matchServiceLocation(locations, '')).toBeNull()
    expect(matchServiceLocation(locations, 'Dirección desconocida')).toBeNull()
  })

  it('does not guess between duplicate address matches', () => {
    expect(
      matchServiceLocation(
        [...locations, { id: 'other', address: 'Calle Mayor 12, Malaga' }],
        'Calle Mayor 12, Málaga',
      ),
    ).toBeNull()
  })
})
