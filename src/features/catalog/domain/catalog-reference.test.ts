import { expect, it } from 'vitest'

import {
  allocateCatalogReference,
  catalogReferenceError,
  catalogReferenceTaken,
} from './catalog-reference'

it('requires a manual reference and matches duplicates ignoring case or edge spaces', () => {
  const items = [{ id: 'existing', sku: 'Mat-001' }]
  expect(catalogReferenceError('   ', items)).toBe('Introduce una referencia.')
  expect(catalogReferenceError('  mat-001 ', items)).toBe(catalogReferenceTaken)
  expect(catalogReferenceError('Mat-002', items)).toBeNull()
})

it('can edit another field of a historical record without silently changing its reference', () => {
  const legacyBlank = { id: 'historic', sku: '' }
  const legacyA = { id: 'historic-a', sku: ' ABC ' }
  const legacyB = { id: 'historic-b', sku: 'abc' }
  const items = [legacyBlank, legacyA, legacyB]
  expect(catalogReferenceError('', items, legacyBlank)).toBeNull()
  expect(catalogReferenceError(' ABC ', items, legacyA)).toBeNull()
  expect(catalogReferenceError('ABC', items, legacyA)).toBe(catalogReferenceTaken)
  expect(catalogReferenceError('ABC2', items, legacyA)).toBeNull()
  expect(catalogReferenceError('', items, legacyA)).toBe('Introduce una referencia.')
})

it('generates a tenant-local reference and retries a candidate already reserved', () => {
  const candidates = [
    '12345678-90ab-4cde-8000-000000000000',
    'abcdef12-3456-4789-8000-000000000000',
  ]
  const scope = new Set(['ml-1234567890ab4cde'])
  const result = allocateCatalogReference(scope, () => candidates.shift() ?? '')
  expect(result).toBe('ML-ABCDEF1234564789')
  expect(scope).toEqual(new Set(['ml-1234567890ab4cde', 'ml-abcdef1234564789']))
  expect(allocateCatalogReference(new Set(), () => '12345678-90ab-4cde-8000-000000000000')).toBe(
    'ML-1234567890AB4CDE',
  )
})
