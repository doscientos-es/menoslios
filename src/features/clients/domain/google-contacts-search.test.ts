import { describe, expect, it } from 'vitest'

import { matchesGoogleContact } from './google-contacts'

describe('contact search', () => {
  const contact = {
    id: 'people/c1',
    name: 'María López',
    company: 'Fontanería Norte',
    email: 'maria@example.com',
    phone: '+34 600 123 456',
  }
  it('finds partial text across fields regardless of case, accents, or extra spaces', () => {
    expect(matchesGoogleContact(contact, '  LOp  fontaneria  ')).toBe(true)
    expect(matchesGoogleContact(contact, 'example.com 123')).toBe(true)
    expect(matchesGoogleContact(contact, 'otro')).toBe(false)
  })
})
