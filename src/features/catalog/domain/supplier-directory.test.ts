import { describe, expect, it } from 'vitest'

import { filterSuppliers, type SupplierDirectoryFilters } from './supplier-directory'

const suppliers = [
  { id: 'one', name: 'Áridos 10', email: 'ventas@example.com', phone: '+34 612 345 678' },
  { id: 'two', name: 'Áridos 2', email: '', phone: '' },
  { id: 'three', name: 'Maderas', email: 'correo-invalido', phone: '912 345 678' },
]

const defaults: SupplierDirectoryFilters = {
  query: '',
  email: 'all',
  phone: 'all',
  sort: 'name-asc',
}

describe('filterSuppliers', () => {
  it('searches names and contact details with accent and typo tolerance', () => {
    expect(
      filterSuppliers(suppliers, { ...defaults, query: 'aridos' }).map((item) => item.id),
    ).toEqual(['two', 'one'])
    expect(
      filterSuppliers(suppliers, { ...defaults, query: 'maderaz' }).map((item) => item.id),
    ).toEqual(['three'])
    expect(
      filterSuppliers(suppliers, { ...defaults, query: 'ventas@example.com' }).map(
        (item) => item.id,
      ),
    ).toEqual(['one'])
  })

  it('filters email quality and phone presence independently', () => {
    expect(
      filterSuppliers(suppliers, { ...defaults, email: 'valid' }).map((item) => item.id),
    ).toEqual(['one'])
    expect(
      filterSuppliers(suppliers, { ...defaults, email: 'needs-review', phone: 'missing' }).map(
        (item) => item.id,
      ),
    ).toEqual(['two'])
    expect(
      filterSuppliers(suppliers, { ...defaults, phone: 'present' }).map((item) => item.id),
    ).toEqual(['one', 'three'])
  })

  it('finds legal names, contact names and fiscal IDs independently of their formatting', () => {
    const records = [
      ...suppliers,
      {
        id: 'fiscal',
        name: 'Ferretería',
        legal_name: 'Suministros López SL',
        contact_name: 'Clara Martín',
        tax_id: 'ES B-12345678',
        email: '',
        phone: '',
      },
    ]
    for (const query of ['suministros lopez', 'clara martin', 'esb12345678', 'B 12345678']) {
      expect(filterSuppliers(records, { ...defaults, query }).map(({ id }) => id)).toEqual([
        'fiscal',
      ])
    }
  })

  it('sorts names in either direction without mutating the source list', () => {
    const original = [...suppliers]
    expect(filterSuppliers(suppliers, defaults).map((item) => item.id)).toEqual([
      'two',
      'one',
      'three',
    ])
    expect(
      filterSuppliers(suppliers, { ...defaults, sort: 'name-desc' }).map((item) => item.id),
    ).toEqual(['three', 'one', 'two'])
    expect(suppliers).toEqual(original)
  })
})
