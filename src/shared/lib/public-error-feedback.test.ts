import { expect, it } from 'vitest'

import { withSupportReference } from './public-error-feedback'

it('only prints an opaque support reference of the expected format', () => {
  const reference = 'dddddddd-dddd-4ddd-addd-dddddddddddd'
  const headers = new Headers({ 'X-Menoslios-Reference': reference })
  expect(withSupportReference('Reintenta.', headers)).toBe(`Reintenta. Referencia: ${reference}.`)
  headers.set('X-Menoslios-Reference', 'private upstream payload')
  expect(withSupportReference('Reintenta.', headers)).toBe('Reintenta.')
})
