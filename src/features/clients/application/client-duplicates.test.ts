import { describe, expect, it } from 'vitest'

import type { Client } from '@/shared/domain/types'

import { findPotentialClientDuplicates } from './client-duplicates'

const original: Client = {
  id: 'a',
  tenantId: 'tenant',
  name: 'Comunidad Álamo',
  taxId: 'H-12345678',
  email: 'admin@example.es',
  phone: '+34 600 123 456',
  address: '',
  notes: '',
}
const blank = { taxId: '', email: '', phone: '' }

describe('client duplicate suggestions', () => {
  it('matches only normalized fiscal ID, phone and email, including Spanish dialing formats', () => {
    for (const phone of ['600 123 456', '+34 600-123-456', '0034 (600) 123 456']) {
      expect(
        findPotentialClientDuplicates(
          { taxId: 'h.12345678', email: ' ADMIN@EXAMPLE.ES ', phone },
          [original],
          'tenant',
        ),
      ).toEqual([{ client: original, reasons: ['mismo NIF/CIF', 'mismo email', 'mismo teléfono'] }])
    }
  })

  it('excludes the record being edited and other tenants even if accidentally supplied', () => {
    expect(
      findPotentialClientDuplicates(
        original,
        [original, { ...original, id: 'b', tenantId: 'other' }],
        'tenant',
        'a',
      ),
    ).toEqual([])
  })

  it('does not suggest name-only, punctuation-only, assumed email aliases or partial phones', () => {
    const accented = { ...original, email: 'área@example.es' }
    const onlyName = { ...blank, name: original.name }
    expect(findPotentialClientDuplicates(onlyName, [original], 'tenant')).toEqual([])
    for (const input of [
      { ...blank, email: 'area@example.es' },
      { ...blank, email: 'área+office@example.es' },
      { ...blank, phone: '123456' },
      { ...blank, phone: '+33 600 123 456' },
      { ...blank, phone: '600 123 456 ext 1' },
    ]) {
      expect(findPotentialClientDuplicates(input, [accented], 'tenant')).toEqual([])
    }
  })
})
