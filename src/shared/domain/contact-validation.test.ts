import { describe, expect, it } from 'vitest'

import {
  isValidContactEmail,
  isValidContactPhone,
  isValidTaxIdentifier,
} from './contact-validation'

describe('shared contact validation', () => {
  it('accepts generic tax identifiers without Spanish document checksums', () => {
    expect(isValidTaxIdentifier('')).toBe(true)
    expect(isValidTaxIdentifier(' DE-123 456 ')).toBe(true)
    expect(isValidTaxIdentifier('AB.123-456')).toBe(true)
    expect(isValidTaxIdentifier('x'.repeat(33))).toBe(false)
    expect(isValidTaxIdentifier('ID/123')).toBe(false)
  })

  it.each(['persona@empresa.example', 'persona@empresa.museum', 'persona@empresa.公司'])(
    'accepts complete email domains: %s',
    (email) => expect(isValidContactEmail(email)).toBe(true),
  )

  it.each([
    'persona@empresa.c',
    'persona@-empresa.es',
    'persona@empresa..es',
    'persona @empresa.es',
  ])('rejects incomplete or malformed email addresses: %s', (email) =>
    expect(isValidContactEmail(email)).toBe(false),
  )

  it.each(['+34 (600) 123-456', '0044 20 7946 0958', '600123456'])(
    'accepts phone numbers with common separators: %s',
    (phone) => expect(isValidContactPhone(phone)).toBe(true),
  )

  it.each(['600-ABC-456', '+34 (600 123 456', '12345678', '600123456789012345'])(
    'rejects malformed or unreasonable phone numbers: %s',
    (phone) => expect(isValidContactPhone(phone)).toBe(false),
  )
})
