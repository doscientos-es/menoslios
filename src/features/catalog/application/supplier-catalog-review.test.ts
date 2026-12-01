import { describe, expect, it } from 'vitest'

import type { CatalogItem } from '@/shared/domain/types'

import { newSupplierReview, prepareSupplierReview } from './supplier-catalog-review'

const line = {
  reference: '10462795',
  name: 'Rollo de protección',
  unit: 'ud',
  netUnitCostCents: 480,
}

describe('supplier catalog review', () => {
  it('does not select lines or use a purchase cost as a sales price', () => {
    const [row] = newSupplierReview([line])
    if (!row) throw new Error('test fixture')
    expect(row.salePrice).toBe('')
    expect(prepareSupplierReview([row], []).items).toEqual([])
    expect(
      prepareSupplierReview([{ ...row, selected: true }], []).items[0]?.unitPriceCents,
    ).toBeNull()
    const result = prepareSupplierReview([{ ...row, selected: true, salePrice: '9,50' }], [])
    expect(result.items).toEqual([
      {
        sku: '10462795',
        name: line.name,
        unit: 'ud',
        unitPriceCents: 950,
        kind: 'material',
        category: '',
      },
    ])
  })

  it('does not overwrite existing references or import a repeated reference twice', () => {
    const rows = newSupplierReview([line, { ...line, name: 'Nombre alternativo' }]).map((row) => ({
      ...row,
      selected: true,
      salePrice: '10',
    }))
    const catalog: CatalogItem[] = [
      {
        id: 'existing',
        tenantId: 'company',
        sku: '10462795',
        name: 'Otro nombre',
        unitPriceCents: 600,
        kind: 'material',
        category: '',
        unit: 'ud',
      },
    ]
    expect(prepareSupplierReview(rows, catalog).items).toEqual([])
    const preview = prepareSupplierReview(rows, [])
    expect(preview.items).toHaveLength(1)
    expect(preview.duplicates.has(1)).toBe(true)
    expect(preview.errors.has(1)).toBe(true)
  })

  it('asks for an unreadable unit and rejects ambiguous or invalid prices', () => {
    const [row] = newSupplierReview([{ ...line, unit: null, netUnitCostCents: null }])
    if (!row) throw new Error('test fixture')
    const pending = { ...row, selected: true, salePrice: '1.204,50' }
    expect(prepareSupplierReview([pending], []).errors.get(0)).toContain('unidad')
    for (const salePrice of ['12,5,0', '-1', '1e3', '1000000000']) {
      expect(prepareSupplierReview([{ ...pending, unit: 'm²', salePrice }], []).items).toEqual([])
    }
    expect(prepareSupplierReview([{ ...pending, unit: 'm²' }], []).items[0]?.unitPriceCents).toBe(
      120450,
    )
  })

  it('keeps the document pack cost tied to the original purchase unit', () => {
    const [row, unknown] = newSupplierReview([
      { ...line, unit: 'pack de 300 m', netUnitCostCents: 4800 },
      { ...line, unit: null, netUnitCostCents: 4800 },
    ])
    expect(row).toMatchObject({
      sourceUnit: 'pack de 300 m',
      netUnitCostCents: 4800,
      salePrice: '',
    })
    expect(unknown?.netUnitCostCents).toBeNull()
  })
})
