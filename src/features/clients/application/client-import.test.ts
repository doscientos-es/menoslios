import { describe, expect, it } from 'vitest'

import { planImport } from '@/shared/domain/table-import'

import { clientImportSchema, clientKeys, fullAddress, suggestClientType } from './client-import'

describe('town, province and postal code', () => {
  it('saves postal code and town as fiscal data and adds everything to the address', () => {
    const plan = planImport(
      [
        ['Nombre', 'Dirección', 'Población', 'Provincia', 'CP'],
        ['Ana', 'Calle Mayor 1', 'Mataró', 'Barcelona', '8300'],
        ['Bea', '', '', '', ''],
      ],
      clientImportSchema,
      new Set(),
    )
    expect('valid' in plan && plan.valid).toEqual([
      expect.objectContaining({
        address: 'Calle Mayor 1, 08300 Mataró (Barcelona)',
        billingPostalCode: '08300',
        billingCity: 'Mataró',
      }),
      expect.not.objectContaining({ billingPostalCode: expect.anything() }),
    ])
  })

  it.each([
    ['Calle Mayor 1', '28013', 'Madrid', 'Madrid', 'Calle Mayor 1, 28013 Madrid'],
    ['', '', '', 'Málaga', 'Málaga'],
    ['Calle Sol 2', '', 'Ronda', '', 'Calle Sol 2, Ronda'],
    ['Calle Sol 2', '', '', '', 'Calle Sol 2'],
  ])('builds «%s» + %s %s %s as «%s»', (street, cp, city, province, expected) => {
    expect(fullAddress(street, cp, city, province)).toBe(expected)
  })
})

describe('client type for an imported sheet', () => {
  const types = [
    { value: 'a', label: 'Particular' },
    { value: 'b', label: 'Constructora' },
    { value: 'c', label: 'Estatal' },
    { value: 'd', label: 'CAM' },
  ]

  it.each([
    ['Constructoras', 'b'],
    ['ESTATALES', 'c'],
    ['cam', 'd'],
    ['Particulares', 'a'],
  ])('matches the sheet %s ignoring case, accents and plural', (sheet, value) => {
    expect(suggestClientType(sheet, types)?.value).toBe(value)
  })

  it('falls back to the first type when no type is named like the sheet', () => {
    expect(suggestClientType('Hoja1', types)?.value).toBe('a')
    expect(suggestClientType(null, types)?.value).toBe('a')
    expect(suggestClientType('Hoja1', [])).toBeUndefined()
  })
})

describe('client import form limits', () => {
  it('accepts a one-character name and the maximum name length', () => {
    expect(clientImportSchema.parse({ Nombre: 'A' }).ok).toBe(true)
    expect(clientImportSchema.parse({ Nombre: 'A'.repeat(160) }).ok).toBe(true)
  })

  it('rejects names longer than the client form allows', () => {
    expect(clientImportSchema.parse({ Nombre: 'A'.repeat(161) })).toMatchObject({ ok: false })
  })
})

describe('client import contact advisories', () => {
  it('shows exact scoped reasons without changing the legacy skip rules', () => {
    const existing = {
      id: 'client',
      tenantId: 'tenant',
      name: 'Empresa de prueba',
      taxId: 'B12345678',
      email: 'compartido@example.es',
      phone: '+34 611 234 567',
      address: '',
      notes: '',
    }
    const keys = clientKeys(
      [existing, { ...existing, id: 'other', tenantId: 'other', phone: '622 111 222' }],
      'tenant',
    )
    const result = planImport(
      [
        ['Nombre', 'NIF', 'Email', 'Teléfono'],
        ['A', 'B-12345678', '', '611 234 567'],
        ['B', '', 'COMPARTIDO@example.es', '622 111 222'],
        ['', '', '', ''],
        ['C', '', '', '0034 611-234-567'],
        ['D', '', 'error', '611 234 567'],
        ['E', '', '', '622 111 222'],
      ],
      clientImportSchema,
      keys.blocking,
      keys.advisory,
    )
    if ('fatal' in result) throw new Error(result.fatal)
    expect(result.valid.map(({ name }) => name)).toEqual(['A', 'C', 'E'])
    expect(result.duplicates).toBe(1)
    expect(result.errors.map(({ line }) => line)).toEqual([6])
    expect(result.advisories).toEqual([
      {
        line: 2,
        skipped: false,
        existing: ['mismo NIF/CIF', 'mismo teléfono'],
        inFile: ['mismo teléfono'],
      },
      { line: 3, skipped: true, existing: ['mismo email'], inFile: ['mismo teléfono'] },
      { line: 5, skipped: false, existing: ['mismo teléfono'], inFile: ['mismo teléfono'] },
      { line: 7, skipped: false, existing: [], inFile: ['mismo teléfono'] },
    ])
  })
})
