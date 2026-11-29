import { expect, it } from 'vitest'

import { groupedMaterialOrderText, groupMaterialOrders } from './grouped-material-order'

const line = {
  supplierId: 'a',
  reason: 'insufficient' as const,
  catalogId: 'pipe',
  estimateNumber: 'P-10',
  name: 'Tubo',
  sku: 'SKU-1',
  unit: 'm',
  missingQuantity: 0.1,
}

it('adds only compatible items and separates suppliers, units, SKUs and exclusions', () => {
  const { groups, excluded } = groupMaterialOrders([
    line,
    { ...line, missingQuantity: 0.2, estimateNumber: 'P-2' },
    { ...line, unit: 'pack' },
    { ...line, sku: 'SKU-2' },
    { ...line, catalogId: null },
    { ...line, catalogId: null },
    { ...line, supplierId: 'b' },
    { ...line, supplierId: null },
    { ...line, reason: 'unit_mismatch' },
  ])
  expect(excluded).toBe(2)
  expect(groups.map((group) => group.supplierId)).toEqual(['a', 'b'])
  expect(groups[0]).toMatchObject({
    estimateNumbers: ['P-2', 'P-10'],
    lines: [
      { missingQuantity: 0.3, unit: 'm' },
      { missingQuantity: 0.1, unit: 'pack' },
      { missingQuantity: 0.1, sku: 'SKU-2' },
      { missingQuantity: 0.1 },
      { missingQuantity: 0.1 },
    ],
  })
  expect(groups[1]?.lines).toHaveLength(1)
})

it('copies only material details, rounding presentation to the inventory precision', () => {
  const order = groupMaterialOrders([line]).groups[0]
  expect(order).toBeDefined()
  const text = groupedMaterialOrderText('Proveedor', 'Servicios SL', order?.lines ?? [])
  expect(text).toContain('Tubo (ref. SKU-1): 0,1 m')
  expect(text).toContain('Servicios SL')
  expect(text).not.toContain('P-10')
})
