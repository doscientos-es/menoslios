import { describe, expect, it } from 'vitest'

import { catalogImportSchema, catalogKeys, prepareCatalogImports } from './catalog-import'

const row = (Nombre: string, Precio = '12,50') => ({ Nombre, Precio })

describe('catalog import form limits', () => {
  it('accepts the maximum name length and a valid price', () => {
    expect(catalogImportSchema.parse(row('A'.repeat(160))).ok).toBe(true)
  })

  it('rejects overlong names and unsafe or excessive prices', () => {
    expect(catalogImportSchema.parse(row('A'.repeat(161))).ok).toBe(false)
    expect(catalogImportSchema.parse(row('Artículo', '999999999999999999999')).ok).toBe(false)
    expect(catalogImportSchema.parse(row('Artículo', '1000000000')).ok).toBe(false)
  })
})

it('does not require an import column and assigns only missing references', () => {
  const rows = [
    catalogImportSchema.parse(row('Sin referencia')),
    catalogImportSchema.parse({
      ...row('Con referencia'),
      Referencia: ' PROVEEDOR-123 ',
    }),
  ]
  const valid = rows.flatMap((entry) => (entry.ok ? [entry.value] : []))
  expect(valid).toHaveLength(2)
  const items = prepareCatalogImports(valid, [], 'tenant', () => 'test')
  expect(items[0]).toMatchObject({ sku: expect.stringMatching(/^ML-[0-9A-F]{16}$/) })
  expect(items[1]).toMatchObject({ sku: 'PROVEEDOR-123', tenantId: 'tenant' })
  expect(catalogKeys(items)).toContain('name:sin referencia')
  expect(catalogKeys(items)).toContain('sku:proveedor-123')
})
