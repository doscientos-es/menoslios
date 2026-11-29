import { describe, expect, it } from 'vitest'

import type { CatalogItem } from '@/shared/domain/types'

import { findCatalogItems, type CatalogFilters } from './catalog-filter'

const sample = { tenantId: 'demo', kind: 'material', category: 'Electricidad', unit: 'ud' } as const
const items: CatalogItem[] = [
  { ...sample, id: 'A', sku: 'C01', name: 'Cable básico', unitPriceCents: 0 },
  { ...sample, id: 'B', sku: 'C02', name: 'Cable reforzado', unitPriceCents: 300 },
  { ...sample, id: 'C', sku: 'C03', name: 'Colocación de cable', kind: 'labor', unitPriceCents: 0 },
  { ...sample, id: 'D', sku: 'C04', name: 'Tubo', category: 'Fontanería', unitPriceCents: 0 },
]
const filters: CatalogFilters = { query: '', kind: 'all', category: 'all', zeroPriceOnly: false }

describe('catalog price review', () => {
  it('defaults to the intact catalogue and counts exact zero prices', () => {
    expect(findCatalogItems(items, filters)).toEqual({ items, zeroPriceCount: 3 })
  })

  it('combines price with text, type and category without mutating the catalogue', () => {
    const matches = findCatalogItems(items, {
      query: 'cable basico',
      kind: 'material',
      category: 'Electricidad',
      zeroPriceOnly: true,
    })
    expect(matches.items.map((item) => item.id)).toEqual(['A'])
    expect(matches.zeroPriceCount).toBe(1)
    expect(items).toHaveLength(4)
  })

  it('does not conflate a matching priced item with a zero price', () => {
    const matches = findCatalogItems(items, { ...filters, query: 'C02', zeroPriceOnly: true })
    expect(matches).toEqual({ items: [], zeroPriceCount: 0 })
  })
})
