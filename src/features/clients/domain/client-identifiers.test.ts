import { describe, expect, it } from 'vitest'

import { clientIdentifierKeys, validateClientIdentifiers } from './client-identifiers'

describe('client identifier validation', () => {
  it('accepts optional and international tax identifiers without Spanish document checksums', () => {
    expect(validateClientIdentifiers({ taxId: '', phone: '', email: '' })).toEqual({})
    expect(validateClientIdentifiers({ taxId: '  DE-123 456 ', phone: '', email: '' })).toEqual({})
  })

  it.each(['12@empresa.c', '12@-empresa.es', '12@empresa..es', '12@empresa.es-'])(
    'rejects incomplete email domains: %s',
    (email) => {
      expect(validateClientIdentifiers({ taxId: '', phone: '', email }).email).toBe(
        'Escribe un correo válido con un dominio completo.',
      )
    },
  )

  it.each(['+34 (600) 123-456', '0044 20 7946 0958', '600123456'])(
    'accepts a phone with valid separators: %s',
    (phone) => {
      expect(validateClientIdentifiers({ taxId: '', phone, email: '' })).toEqual({})
    },
  )

  it.each(['600-ABC-456', '+34 (600 123 456', '12345678', '600123456789012345'])(
    'rejects malformed or unreasonable phone numbers: %s',
    (phone) => {
      expect(validateClientIdentifiers({ taxId: '', phone, email: '' }).phone).toBeTruthy()
    },
  )

  it('does not create duplicate-matching keys for malformed phone numbers', () => {
    expect(clientIdentifierKeys({ taxId: '', phone: '600-ABC-456', email: '' })).toEqual([])
  })
})
